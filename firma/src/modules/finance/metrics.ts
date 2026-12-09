/**
 * All indicators are computed here, locally, from the Dataset.
 * The AI only ever receives the output of this file (never the journal).
 */
import { norm } from "./parse/workbook";
import type { Dataset } from "./types";

export type Severity = "high" | "medium" | "low" | "good";

export type AlertId =
  | "loss"
  | "profit"
  | "cash_negative"
  | "cash_low"
  | "cash_ok"
  | "receivables_slow"
  | "payables_high"
  | "payroll_heavy"
  | "below_break_even"
  | "margin_low"
  | "sales_growing"
  | "sales_falling"
  | "improving"
  | "unusual_expense";

export interface Alert {
  id: AlertId;
  severity: Severity;
  /** Raw numbers / labels; the UI formats and translates them. */
  params: Record<string, number | string>;
}

export interface MonthPoint {
  month: string;
  revenue: number;
  cogs: number;
  grossMargin: number;
  opex: number;
  costs: number;
  result: number;
}

export interface PartnerBalance {
  name: string;
  invoiced: number;
  settled: number;
  balance: number;
}

export interface Metrics {
  months: string[];
  monthly: MonthPoint[];
  revenue: number;
  cogs: number;
  grossMargin: number;
  grossMarginPct: number;
  opex: number;
  result: number;
  resultPct: number;
  categories: { label: string; total: number; share: number }[];
  avgMonthlyRevenue: number;
  breakEvenMonthlyRevenue: number | null;
  revenueGrowthPct: number | null;
  bestMonth: MonthPoint | null;
  worstMonth: MonthPoint | null;
  cash: {
    closing: number;
    lowest: number;
    lowestMonth: string;
    negativeMonths: number;
    firstNegativeMonth: string | null;
    totalIn: number;
    totalOut: number;
    avgNet: number;
  } | null;
  position: {
    receivables: number | null;
    payables: number | null;
    inventory: number | null;
    loans: number | null;
    equity: number | null;
    fixed: number | null;
  };
  /** Days until clients pay / until suppliers are paid / stock sits on shelf. */
  collectionDays: number | null;
  paymentDays: number | null;
  inventoryDays: number | null;
  clients: PartnerBalance[];
  suppliers: PartnerBalance[];
  unusual: { month: string; label: string; value: number; usual: number; pct: number }[];
  forecast: { month: string; revenue: number; result: number; net: number | null; closing: number | null }[];
  alerts: Alert[];
  health: "good" | "watch" | "bad";
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export function nextMonth(month: string, step = 1): string {
  const [y, m] = month.split("-").map(Number);
  const total = (y ?? 0) * 12 + ((m ?? 1) - 1) + step;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Straight-line trend through the series, continued `steps` points ahead. */
export function trend(values: number[], steps: number): number[] {
  const n = values.length;
  if (n === 0) return Array.from({ length: steps }, () => 0);
  if (n === 1) return Array.from({ length: steps }, () => values[0] ?? 0);
  const xMean = (n - 1) / 2;
  const yMean = avg(values);
  let num = 0;
  let den = 0;
  values.forEach((y, x) => {
    num += (x - xMean) * (y - yMean);
    den += (x - xMean) ** 2;
  });
  const slope = den ? num / den : 0;
  const intercept = yMean - slope * xMean;
  return Array.from({ length: steps }, (_, i) => intercept + slope * (n + i));
}

function partnerBalances(d: Dataset, prefix: string, debitIsInvoice: boolean): PartnerBalance[] {
  const map = new Map<string, PartnerBalance>();
  for (const l of d.journal) {
    if (!l.account.startsWith(prefix) || !l.partner) continue;
    const p = map.get(l.partner) ?? { name: l.partner, invoiced: 0, settled: 0, balance: 0 };
    map.set(l.partner, p);
    const isInvoice = (l.side === "D") === debitIsInvoice;
    if (isInvoice) p.invoiced += l.amount;
    else p.settled += l.amount;
  }
  return [...map.values()]
    .map((p) => ({ ...p, balance: round2(p.invoiced - p.settled) }))
    .sort((a, b) => b.balance - a.balance);
}

function trialBalance(d: Dataset, prefix: string): number | null {
  const rows = d.trial.filter((t) => t.account.startsWith(prefix));
  if (!rows.length) return null;
  return Math.abs(sum(rows.map((t) => t.debitBalance - t.creditBalance)));
}

export function computeMetrics(d: Dataset): Metrics {
  const monthly: MonthPoint[] = d.pnl.map((m) => {
    const opex = sum(Object.values(m.expenses));
    return {
      month: m.month,
      revenue: m.revenue,
      cogs: m.cogs,
      grossMargin: m.grossMargin,
      opex,
      costs: m.cogs + opex,
      result: m.result,
    };
  });
  const months = monthly.map((m) => m.month);
  const revenue = sum(monthly.map((m) => m.revenue));
  const cogs = sum(monthly.map((m) => m.cogs));
  const grossMargin = sum(monthly.map((m) => m.grossMargin));
  const opex = sum(monthly.map((m) => m.opex));
  const result = sum(monthly.map((m) => m.result));
  const grossMarginPct = revenue ? (grossMargin / revenue) * 100 : 0;
  const resultPct = revenue ? (result / revenue) * 100 : 0;

  const categories = d.expenseLabels
    .map((label) => {
      const total = sum(d.pnl.map((m) => m.expenses[label] ?? 0));
      return { label, total, share: revenue ? (total / revenue) * 100 : 0 };
    })
    .sort((a, b) => b.total - a.total);

  const n = monthly.length;
  const avgMonthlyRevenue = n ? revenue / n : 0;
  const breakEvenMonthlyRevenue = grossMarginPct > 0 && n ? opex / n / (grossMarginPct / 100) : null;
  const first = monthly[0];
  const last = monthly[n - 1];
  const revenueGrowthPct =
    first && last && n > 1 && first.revenue ? ((last.revenue - first.revenue) / first.revenue) * 100 : null;
  const byResult = [...monthly].sort((a, b) => b.result - a.result);
  const bestMonth = byResult[0] ?? null;
  const worstMonth = byResult[byResult.length - 1] ?? null;

  // Cash
  let cash: Metrics["cash"] = null;
  if (d.cash.length) {
    const lowest = d.cash.reduce((a, b) => (b.closing < a.closing ? b : a));
    const negatives = d.cash.filter((c) => c.closing < 0);
    cash = {
      closing: d.cash[d.cash.length - 1]?.closing ?? 0,
      lowest: lowest.closing,
      lowestMonth: lowest.month,
      negativeMonths: negatives.length,
      firstNegativeMonth: negatives[0]?.month ?? null,
      totalIn: sum(d.cash.map((c) => c.inflows)),
      totalOut: sum(d.cash.map((c) => sum(Object.values(c.outflows)))),
      avgNet: avg(d.cash.map((c) => c.net)),
    };
  }

  // Position: balance sheet first, then trial balance.
  const bal = (kind: string) => {
    const items = d.balance.filter((b) => b.kind === kind);
    return items.length ? sum(items.map((b) => b.value)) : null;
  };
  const clients = partnerBalances(d, "411", true);
  const suppliers = partnerBalances(d, "401", false);
  const position = {
    receivables: bal("receivables") ?? trialBalance(d, "411"),
    payables: bal("payables") ?? trialBalance(d, "401"),
    inventory: bal("inventory") ?? trialBalance(d, "371"),
    loans: bal("loans") ?? trialBalance(d, "162"),
    equity: bal("equity"),
    fixed: bal("fixed"),
  };
  const days = n * 30.4;
  const collectionDays =
    position.receivables != null && revenue > 0 ? (position.receivables / revenue) * days : null;
  const paymentDays = position.payables != null && cogs > 0 ? (position.payables / cogs) * days : null;
  const inventoryDays = position.inventory != null && cogs > 0 ? (position.inventory / cogs) * days : null;

  // Unusual expenses: clearly above the average of the previous three months.
  const unusual: Metrics["unusual"] = [];
  const minJump = avgMonthlyRevenue * 0.005;
  for (const label of d.expenseLabels) {
    const series = d.pnl.map((m) => m.expenses[label] ?? 0);
    for (let i = 3; i < series.length; i++) {
      const usual = avg(series.slice(i - 3, i));
      const value = series[i] ?? 0;
      if (usual > 0 && value > usual * 1.2 && value - usual > minJump) {
        unusual.push({
          month: d.pnl[i]?.month ?? "",
          label,
          value,
          usual,
          pct: ((value - usual) / usual) * 100,
        });
      }
    }
  }
  unusual.sort((a, b) => b.pct - a.pct);

  // Forecast: three months ahead on the current trend.
  const forecast: Metrics["forecast"] = [];
  if (n >= 3 && last) {
    const rev = trend(monthly.map((m) => m.revenue), 3);
    const res = trend(monthly.map((m) => m.result), 3);
    const net = d.cash.length >= 3 ? trend(d.cash.map((c) => c.net), 3) : null;
    let running = cash?.closing ?? 0;
    for (let i = 0; i < 3; i++) {
      const netI = net ? (net[i] ?? 0) : null;
      if (netI != null) running += netI;
      forecast.push({
        month: nextMonth(last.month, i + 1),
        revenue: Math.max(0, rev[i] ?? 0),
        result: res[i] ?? 0,
        net: netI,
        closing: netI != null ? running : null,
      });
    }
  }

  // Alerts, most serious first.
  const alerts: Alert[] = [];
  if (n) {
    if (result < 0) alerts.push({ id: "loss", severity: "high", params: { amount: -result, months: n } });
    else alerts.push({ id: "profit", severity: "good", params: { amount: result, pct: resultPct } });
  }
  if (cash) {
    const avgOut = cash.totalOut / d.cash.length;
    if (cash.closing < 0)
      alerts.push({
        id: "cash_negative",
        severity: "high",
        params: { amount: -cash.closing, since: cash.firstNegativeMonth ?? "" },
      });
    else if (cash.closing < avgOut)
      alerts.push({ id: "cash_low", severity: "medium", params: { amount: cash.closing, monthly: avgOut } });
    else alerts.push({ id: "cash_ok", severity: "good", params: { amount: cash.closing } });
  }
  if (collectionDays != null && position.receivables != null && collectionDays > 60) {
    alerts.push({
      id: "receivables_slow",
      severity: collectionDays > 90 ? "high" : "medium",
      params: { amount: position.receivables, days: Math.round(collectionDays) },
    });
  }
  if (position.payables != null && position.payables > 0 && paymentDays != null && paymentDays > 60) {
    alerts.push({
      id: "payables_high",
      severity: "medium",
      params: { amount: position.payables, days: Math.round(paymentDays) },
    });
  }
  if (breakEvenMonthlyRevenue != null && avgMonthlyRevenue < breakEvenMonthlyRevenue) {
    alerts.push({
      id: "below_break_even",
      severity: "medium",
      params: { need: breakEvenMonthlyRevenue, have: avgMonthlyRevenue },
    });
  }
  const payroll = sum(
    categories.filter((c) => /salar|contribu|payroll|wage|personal/.test(norm(c.label))).map((c) => c.total),
  );
  if (revenue > 0 && payroll / revenue > 0.3) {
    alerts.push({
      id: "payroll_heavy",
      severity: "medium",
      params: { amount: payroll, pct: (payroll / revenue) * 100 },
    });
  }
  if (n && revenue > 0 && grossMarginPct < 20) {
    alerts.push({ id: "margin_low", severity: "medium", params: { pct: grossMarginPct } });
  }
  for (const u of unusual.slice(0, 3)) {
    alerts.push({
      id: "unusual_expense",
      severity: "low",
      params: { label: u.label, month: u.month, value: u.value, usual: u.usual, pct: u.pct },
    });
  }
  if (revenueGrowthPct != null && first && last) {
    if (revenueGrowthPct >= 5)
      alerts.push({
        id: "sales_growing",
        severity: "good",
        params: { pct: revenueGrowthPct, from: first.revenue, to: last.revenue },
      });
    else if (revenueGrowthPct <= -5)
      alerts.push({
        id: "sales_falling",
        severity: "medium",
        params: { pct: -revenueGrowthPct, from: first.revenue, to: last.revenue },
      });
  }
  if (n >= 6) {
    const early = avg(monthly.slice(0, 3).map((m) => m.result));
    const late = avg(monthly.slice(-3).map((m) => m.result));
    if (late > early && result < 0) alerts.push({ id: "improving", severity: "good", params: { early: -early, late: -late } });
  }
  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2, good: 3 };
  alerts.sort((a, b) => order[a.severity] - order[b.severity]);

  const health = alerts.some((a) => a.severity === "high")
    ? "bad"
    : alerts.some((a) => a.severity === "medium")
      ? "watch"
      : "good";

  return {
    months,
    monthly,
    revenue,
    cogs,
    grossMargin,
    grossMarginPct,
    opex,
    result,
    resultPct,
    categories,
    avgMonthlyRevenue,
    breakEvenMonthlyRevenue,
    revenueGrowthPct,
    bestMonth,
    worstMonth,
    cash,
    position,
    collectionDays,
    paymentDays,
    inventoryDays,
    clients,
    suppliers,
    unusual,
    forecast,
    alerts,
    health,
  };
}
