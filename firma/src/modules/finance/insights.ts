/**
 * Plain-language insights computed locally: the 0–100 health score and "what changed lately".
 * Nothing here leaves the browser except through buildAiContext().
 */
import { norm } from "./parse/workbook";
import type { Metrics } from "./metrics";
import type { Dataset } from "./types";

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

export type HealthFocus = "cash" | "profit" | "clients" | "sales" | "suppliers" | "none";

export interface HealthScore {
  /** 0 (serious trouble) to 100 (very healthy). */
  score: number;
  band: "good" | "watch" | "bad";
  /** The weakest area, named next to the score; "none" when nothing stands out. */
  focus: HealthFocus;
}

/**
 * One number for the whole business. Points: money in the bank 30, profit 30, how fast clients pay 15,
 * sales direction 15, bills to suppliers 10. Areas missing from the file are left out and the rest rescaled.
 */
export function healthScore(m: Metrics): HealthScore {
  const parts: { key: Exclude<HealthFocus, "none">; max: number; ratio: number }[] = [];
  if (m.cash) {
    const monthlyOut = m.cash.totalOut / Math.max(1, m.months.length);
    // Full points from two months of payments in the bank; zero when the account is empty or below zero.
    const ratio = m.cash.closing <= 0 ? 0 : monthlyOut > 0 ? clamp(m.cash.closing / (2 * monthlyOut)) : 1;
    parts.push({ key: "cash", max: 30, ratio });
  }
  // Losing 20% of sales or more gives zero; keeping 10% or more gives full points.
  if (m.months.length) parts.push({ key: "profit", max: 30, ratio: clamp((m.resultPct + 20) / 30) });
  if (m.collectionDays != null) parts.push({ key: "clients", max: 15, ratio: clamp((120 - m.collectionDays) / 90) });
  if (m.revenueGrowthPct != null) parts.push({ key: "sales", max: 15, ratio: clamp((m.revenueGrowthPct + 10) / 20) });
  if (m.paymentDays != null) parts.push({ key: "suppliers", max: 10, ratio: clamp((120 - m.paymentDays) / 75) });

  const max = sum(parts.map((p) => p.max));
  if (!max) return { score: 0, band: "bad", focus: "none" };
  const score = Math.round((sum(parts.map((p) => p.max * p.ratio)) / max) * 100);
  const weakest = parts.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  return {
    score,
    band: score >= 75 ? "good" : score >= 50 ? "watch" : "bad",
    focus: weakest.ratio < 0.6 ? weakest.key : "none",
  };
}

/** Salaries plus contributions in the latest month. */
export function payrollMonthly(d: Dataset): number {
  const last = d.pnl[d.pnl.length - 1];
  if (!last) return 0;
  return sum(
    Object.entries(last.expenses)
      .filter(([label]) => /salar|contribu|payroll|wage|personal/.test(norm(label)))
      .map(([, v]) => v),
  );
}

export type ChangeKind =
  | "sales_up"
  | "sales_down"
  | "left_more"
  | "left_less"
  | "loss_smaller"
  | "loss_bigger"
  | "unusual_expense"
  | "cash_up"
  | "cash_down"
  | "collected"
  | "late_client"
  | "quiet";

export interface Change {
  kind: ChangeKind;
  tone: "good" | "warn" | "bad" | "info";
  /** Raw numbers / names; the UI formats and translates them. */
  params: Record<string, number | string>;
}

export interface ChangeSummary {
  /** "week" when the file has day-by-day entries, otherwise the latest month. */
  mode: "week" | "month";
  from: string;
  to: string;
  items: Change[];
}

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** Clients with an unpaid balance whose oldest unpaid invoice is more than 30 days old (payments settle oldest first). */
export function lateClients(d: Dataset, asOf: string): { name: string; amount: number; days: number }[] {
  const byClient = new Map<string, { invoices: { date: string; amount: number }[]; paid: number }>();
  for (const l of d.journal) {
    if (!l.account.startsWith("411") || !l.partner || l.date > asOf) continue;
    const c = byClient.get(l.partner) ?? { invoices: [], paid: 0 };
    byClient.set(l.partner, c);
    if (l.side === "D") c.invoices.push({ date: l.date, amount: l.amount });
    else c.paid += l.amount;
  }
  const late: { name: string; amount: number; days: number }[] = [];
  for (const [name, c] of byClient) {
    let left = c.paid;
    let oldest: string | null = null;
    let unpaid = 0;
    for (const inv of [...c.invoices].sort((a, b) => a.date.localeCompare(b.date))) {
      const covered = Math.min(left, inv.amount);
      left -= covered;
      const rest = inv.amount - covered;
      if (rest > 0.005) {
        oldest ??= inv.date;
        unpaid += rest;
      }
    }
    if (!oldest) continue;
    const days = daysBetween(oldest, asOf);
    if (days > 30) late.push({ name, amount: Math.round(unpaid), days });
  }
  return late.sort((a, b) => b.days - a.days || b.amount - a.amount);
}

const TONE_ORDER = { bad: 0, warn: 1, good: 2, info: 3 } as const;

export function changeSummary(d: Dataset, m: Metrics): ChangeSummary | null {
  const lastDate = d.journal.reduce((a, l) => (l.date > a ? l.date : a), "");
  const recent = lastDate ? new Set(d.journal.filter((l) => l.date > addDays(lastDate, -35)).map((l) => l.date)) : null;
  const items: Change[] = [];
  let mode: ChangeSummary["mode"];
  let from: string;
  let to: string;

  if (lastDate && recent && recent.size >= 6) {
    // Day-by-day entries: the last seven days against the four weeks before.
    mode = "week";
    to = lastDate;
    from = addDays(lastDate, -6);
    const baseFrom = addDays(from, -28);
    const cur = d.journal.filter((l) => l.date >= from && l.date <= to);
    const base = d.journal.filter((l) => l.date >= baseFrom && l.date < from);
    const total = (lines: typeof cur, test: (l: (typeof cur)[number]) => boolean) =>
      sum(lines.filter(test).map((l) => l.amount));
    const isSale = (l: (typeof cur)[number]) => l.account.startsWith("70") && l.side === "C";
    const sales = total(cur, isSale);
    const usualSales = total(base, isSale) / 4;
    pushSales(items, sales, usualSales);

    const accounts = new Set(cur.filter((l) => l.account.startsWith("6") && l.side === "D").map((l) => l.account));
    for (const account of accounts) {
      const isIt = (l: (typeof cur)[number]) => l.account === account && l.side === "D";
      const value = total(cur, isIt);
      // Compare with a usual week that has this cost, so monthly bills (rent) do not look unusual.
      const weeks = [0, 1, 2, 3]
        .map((w) => total(base.filter((l) => l.date >= addDays(baseFrom, w * 7) && l.date < addDays(baseFrom, w * 7 + 7)), isIt))
        .filter((v) => v > 0);
      const usual = avg(weeks);
      if (usual > 0 && value > usual * 1.5 && value - usual > usualSales * 0.02) {
        items.push({ kind: "unusual_expense", tone: "warn", params: { label: accountLabel(d, account), value, usual } });
      }
    }
    const collected = total(cur, (l) => l.account.startsWith("411") && l.side === "C");
    if (collected > 0) items.push({ kind: "collected", tone: "good", params: { amount: collected } });
    const bank = (l: (typeof cur)[number]) => l.account.startsWith("512") || l.account.startsWith("531");
    const net = total(cur, (l) => bank(l) && l.side === "D") - total(cur, (l) => bank(l) && l.side === "C");
    pushCash(items, net, m.cash?.closing ?? 0);
  } else {
    // One posting per month: the latest month against the three before it.
    const n = m.monthly.length;
    const last = m.monthly[n - 1];
    if (!last) return null;
    mode = "month";
    from = to = last.month;
    const before = m.monthly.slice(Math.max(0, n - 4), n - 1);
    if (before.length) {
      pushSales(items, last.revenue, avg(before.map((x) => x.revenue)));
      const diff = last.result - avg(before.map((x) => x.result));
      if (Math.abs(diff) > Math.max(1, m.avgMonthlyRevenue * 0.01)) {
        const loss = last.result < 0;
        items.push(
          diff > 0
            ? { kind: loss ? "loss_smaller" : "left_more", tone: "good", params: { amount: diff } }
            : { kind: loss ? "loss_bigger" : "left_less", tone: "warn", params: { amount: -diff } },
        );
      }
    }
    for (const u of m.unusual.filter((x) => x.month === last.month).slice(0, 2)) {
      items.push({ kind: "unusual_expense", tone: "warn", params: { label: u.label, value: u.value, usual: u.usual } });
    }
    const cashNow = d.cash[d.cash.length - 1];
    const cashBefore = d.cash[d.cash.length - 2];
    if (cashNow && cashNow.month === last.month) {
      if (cashNow.inflows > 0) items.push({ kind: "collected", tone: "good", params: { amount: cashNow.inflows } });
      if (cashBefore) pushCash(items, cashNow.closing - cashBefore.closing, cashNow.closing);
    }
  }

  const asOf = mode === "week" ? to : lastDate || `${to}-28`;
  for (const c of lateClients(d, asOf).slice(0, 2)) {
    items.push({ kind: "late_client", tone: c.days > 60 ? "bad" : "warn", params: c });
  }
  if (!items.length) items.push({ kind: "quiet", tone: "info", params: {} });
  items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
  return { mode, from, to, items };
}

function pushSales(items: Change[], now: number, usual: number) {
  if (usual <= 0) return;
  const pct = ((now - usual) / usual) * 100;
  if (pct >= 5) items.push({ kind: "sales_up", tone: "good", params: { now, usual, pct } });
  else if (pct <= -5) items.push({ kind: "sales_down", tone: "warn", params: { now, usual, pct: -pct } });
}

function pushCash(items: Change[], net: number, closing: number) {
  if (Math.abs(net) < 1) return;
  if (net > 0) items.push({ kind: "cash_up", tone: "good", params: { amount: net } });
  else items.push({ kind: "cash_down", tone: closing < 0 ? "bad" : "warn", params: { amount: -net } });
}

function accountLabel(d: Dataset, account: string): string {
  const fromSheet = d.expenseLabels.find((l) => new RegExp(`\\b${account}\\b`).test(l));
  return fromSheet ?? d.trial.find((t) => t.account === account)?.name ?? account;
}
