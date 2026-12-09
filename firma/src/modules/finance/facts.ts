/**
 * Every figure the assistant may quote, with where it comes from (sheet, account, period).
 * Answers cite these by id, so the "source" shown under an answer is read from the file, not written by the AI.
 */
import type { Pair } from "@/shared/i18n";
import { healthScore, payrollMonthly } from "./insights";
import type { Metrics } from "./metrics";
import type { Dataset, SheetKind } from "./types";

export type ChartId = "sales" | "cash" | "costs" | "clients" | "forecast";
export const CHART_IDS: readonly ChartId[] = ["sales", "cash", "costs", "clients", "forecast"];

export interface Fact {
  id: string;
  label: Pair;
  /** Client / supplier this figure is about (real name; coded before it reaches the AI). */
  partner?: string;
  value: number;
  unit: "money" | "days" | "pct" | "score";
  sheet: SheetKind;
  account?: string;
  /** YYYY-MM or YYYY-MM-DD; equal when the figure is for one moment. */
  from: string;
  to: string;
  /** Calculated by the app from the file rather than read from one cell. */
  computed?: boolean;
}

export function buildFacts(d: Dataset, m: Metrics): Fact[] {
  const first = m.months[0] ?? "";
  const last = m.months[m.months.length - 1] ?? "";
  const cashLast = d.cash[d.cash.length - 1]?.month ?? last;
  const acct = (prefix: string) =>
    d.trial.find((t) => t.account.startsWith(prefix))?.account ??
    d.journal.find((l) => l.account.startsWith(prefix))?.account;
  const facts: Fact[] = [];
  const add = (
    id: string,
    label: Pair,
    value: number | null | undefined,
    unit: Fact["unit"],
    sheet: SheetKind,
    from: string,
    to: string,
    extra: { account?: string | undefined; partner?: string; computed?: boolean } = {},
  ) => {
    if (value == null || !Number.isFinite(value)) return;
    const { account, ...rest } = extra;
    facts.push({ id, label, value, unit, sheet, from, to, ...rest, ...(account ? { account } : {}) });
  };
  const position = (prefix: string): SheetKind => (d.balance.length ? "balance" : d.trial.length ? "trial" : acct(prefix) ? "journal" : "balance");

  if (m.months.length) {
    add("sales", ["Ai vândut", "You sold"], m.revenue, "money", "pnl", first, last, { account: acct("70") });
    add("goods", ["Marfa vândută", "Goods sold"], m.cogs, "money", "pnl", first, last, { account: acct("607") });
    add("other_costs", ["Celelalte cheltuieli", "Other spending"], m.opex, "money", "pnl", first, last);
    add("result", ["Ce a rămas (sau pierdere, cu minus)", "What was left (a loss if negative)"], m.result, "money", "pnl", first, last);
    add("avg_sales", ["Vânzări medii pe lună", "Average sales per month"], m.avgMonthlyRevenue, "money", "pnl", first, last, { computed: true });
    add("break_even", ["Vânzări necesare pe lună ca să ieși pe zero", "Monthly sales needed to break even"], m.breakEvenMonthlyRevenue, "money", "pnl", first, last, { computed: true });
    const lastMonth = m.monthly[m.monthly.length - 1];
    add("sales_last", ["Vânzări în ultima lună", "Sales in the latest month"], lastMonth?.revenue, "money", "pnl", last, last, { account: acct("70") });
    add("result_last", ["Ce a rămas în ultima lună", "What was left in the latest month"], lastMonth?.result, "money", "pnl", last, last);
    const payroll = payrollMonthly(d);
    if (payroll > 0) add("payroll_month", ["Salarii și contribuții pe lună", "Salaries and contributions per month"], payroll, "money", "pnl", last, last, { account: acct("641") });
    m.categories.forEach((c, i) =>
      add(`cost_${i + 1}`, [c.label, c.label], c.total, "money", "pnl", first, last, { account: d.expenseAccounts?.[c.label] }),
    );
  }
  if (m.cash) {
    add("cash_now", ["Bani în cont", "Money in the bank"], m.cash.closing, "money", "cash", cashLast, cashLast, { account: acct("512") });
    add("cash_lowest", ["Cel mai mic nivel al banilor din cont", "Lowest money in the bank"], m.cash.lowest, "money", "cash", m.cash.lowestMonth, m.cash.lowestMonth);
    add("cash_in", ["Bani intrați în cont", "Money that came in"], m.cash.totalIn, "money", "cash", d.cash[0]?.month ?? first, cashLast);
    add("cash_out", ["Bani ieșiți din cont", "Money that went out"], m.cash.totalOut, "money", "cash", d.cash[0]?.month ?? first, cashLast);
  }
  add("to_collect", ["De încasat de la clienți", "To collect from clients"], m.position.receivables, "money", position("411"), last, last, { account: acct("411") });
  add("to_pay", ["De plătit furnizorilor", "To pay to suppliers"], m.position.payables, "money", position("401"), last, last, { account: acct("401") });
  add("stock", ["Marfă în stoc", "Goods in stock"], m.position.inventory, "money", position("371"), last, last, { account: acct("371") });
  add("loans", ["Împrumuturi de la bancă", "Bank loans"], m.position.loans, "money", position("162"), last, last, { account: acct("162") });
  add("collect_days", ["Zile până plătesc clienții", "Days until clients pay"], m.collectionDays, "days", position("411"), first, last, { account: acct("411"), computed: true });
  add("pay_days", ["Zile până plătești furnizorii", "Days until you pay suppliers"], m.paymentDays, "days", position("401"), first, last, { account: acct("401"), computed: true });
  m.clients
    .filter((c) => c.balance > 0)
    .slice(0, 5)
    .forEach((c, i) => add(`client_${i + 1}`, ["De încasat de la", "To collect from"], c.balance, "money", "journal", first, last, { account: acct("411"), partner: c.name }));
  m.suppliers
    .filter((s) => s.balance > 0)
    .slice(0, 5)
    .forEach((s, i) => add(`supplier_${i + 1}`, ["De plătit către", "To pay to"], s.balance, "money", "journal", first, last, { account: acct("401"), partner: s.name }));
  const f = m.forecast[m.forecast.length - 1];
  if (f) {
    add("next_sales", ["Vânzări estimate peste trei luni", "Estimated sales in three months"], f.revenue, "money", "pnl", f.month, f.month, { computed: true });
    add("next_cash", ["Bani în cont, estimat peste trei luni", "Money in the bank, estimated in three months"], f.closing, "money", "cash", f.month, f.month, { computed: true });
  }
  if (m.months.length) add("score", ["Scorul de sănătate al firmei", "Business health score"], healthScore(m).score, "score", "pnl", first, last, { computed: true });
  return facts;
}

const TAG = /\[\[\s*(surse|sursa|sources|source|grafic|chart)\s*:\s*([^\]]*)\]\]/gi;

/** Splits an AI answer into the text to show, the facts it cites and the chart it asks for. */
export function parseAnswer(raw: string, known: readonly string[]): { text: string; facts: string[]; chart?: ChartId } {
  const facts: string[] = [];
  let chart: ChartId | undefined;
  let text = raw.replace(TAG, (_all, kind: string, body: string) => {
    const values = body.split(/[,;\s]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
    if (/^(grafic|chart)$/i.test(kind)) chart = CHART_IDS.find((c) => values.includes(c)) ?? chart;
    else for (const v of values) if (known.includes(v) && !facts.includes(v)) facts.push(v);
    return "";
  });
  // While the answer is still arriving, hide a tag that has started but not closed yet.
  const open = text.lastIndexOf("[[");
  if (open !== -1 && !text.includes("]]", open)) text = text.slice(0, open);
  return { text: text.trimEnd(), facts: facts.slice(0, 6), ...(chart ? { chart } : {}) };
}
