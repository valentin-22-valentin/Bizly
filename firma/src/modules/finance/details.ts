/**
 * The detail screens under "Numbers". Every figure in the app (a card, an answer, a source, a change)
 * leads to one of these, and each one can open the conversation on its own subject.
 */
import type { Pair } from "@/shared/i18n";
import type { QuickId } from "./answers";
import type { ChartId } from "./facts";
import type { ChangeKind } from "./insights";
import type { Metrics } from "./metrics";
import type { Dataset } from "./types";

export const DETAIL_IDS = [
  "bani",
  "vanzari",
  "cheltuieli",
  "profit",
  "clienti",
  "furnizori",
  "urmeaza",
  "scor",
  "inregistrari",
] as const;
export type DetailId = (typeof DETAIL_IDS)[number];

export function detailSearch(search: Record<string, unknown>): { d?: DetailId } {
  const d = DETAIL_IDS.find((id) => id === search["d"]);
  return d ? { d } : {};
}

const CHART_DETAIL: Record<ChartId, DetailId> = {
  sales: "vanzari",
  cash: "bani",
  costs: "cheltuieli",
  clients: "clienti",
  forecast: "urmeaza",
};
export const detailForChart = (chart: ChartId): DetailId => CHART_DETAIL[chart];

/** Fact ids come from buildFacts(). */
export function detailForFact(id: string): DetailId {
  if (id.startsWith("next_")) return "urmeaza";
  if (id.startsWith("cash_")) return "bani";
  if (id === "score") return "scor";
  if (id.startsWith("result")) return "profit";
  if (id.startsWith("cost_") || id === "goods" || id === "other_costs" || id === "payroll_month") return "cheltuieli";
  if (id.startsWith("client_") || id === "to_collect" || id === "collect_days") return "clienti";
  if (id.startsWith("supplier_") || ["to_pay", "pay_days", "loans", "stock"].includes(id)) return "furnizori";
  return "vanzari";
}

const CHANGE_DETAIL: Record<ChangeKind, DetailId> = {
  sales_up: "vanzari",
  sales_down: "vanzari",
  left_more: "profit",
  left_less: "profit",
  loss_smaller: "profit",
  loss_bigger: "profit",
  unusual_expense: "cheltuieli",
  cash_up: "bani",
  cash_down: "bani",
  collected: "clienti",
  late_client: "clienti",
  quiet: "scor",
};
export const detailForChange = (kind: ChangeKind): DetailId => CHANGE_DETAIL[kind];

/** Where "See details" under an answer leads: the chart's subject first, else the first source. */
export function detailForAnswer(answer: { chart?: ChartId; facts?: string[] }): DetailId | null {
  if (answer.chart) return detailForChart(answer.chart);
  const first = answer.facts?.[0];
  return first ? detailForFact(first) : null;
}

/**
 * "Ask about this": a ready-made answer where one fits (works without a key),
 * otherwise a question placed in the box for the owner to send.
 */
const ASK: Record<DetailId, { quick: QuickId } | { q: Pair }> = {
  bani: { quick: "payroll" },
  cheltuieli: { quick: "costs" },
  clienti: { quick: "clients" },
  urmeaza: { quick: "next" },
  scor: { quick: "health" },
  vanzari: { q: ["Cum merg vânzările mele și ce pot face ca să vând mai mult?", "How are my sales doing and what can I do to sell more?"] },
  profit: { q: ["Cu cât am rămas după toate cheltuielile și cum pot rămâne cu mai mult?", "How much did I keep after all costs and how can I keep more?"] },
  furnizori: { q: ["Cât am de plătit furnizorilor și în ce ordine să plătesc?", "How much do I owe suppliers and in what order should I pay?"] },
  inregistrari: { q: ["Ce ar trebui să verific în înregistrările firmei?", "What should I check in the business entries?"] },
};
export function askSearch(id: DetailId, lang: "ro" | "en"): { q?: string; quick?: QuickId } {
  const ask = ASK[id];
  return "quick" in ask ? { quick: ask.quick } : { q: ask.q[lang === "ro" ? 0 : 1] };
}

export interface Headline {
  id: "bani" | "vanzari" | "cheltuieli" | "profit";
  value: number;
  /** YYYY-MM the value is for. */
  month: string;
  /** Change since the month before: percent for sales and spending, money for the bank and what was left. */
  delta: number | null;
  deltaUnit: "pct" | "money";
  /** Whether that change is good news. Spending going up is not. */
  good: boolean | null;
}

/** The four big cards: the latest month and how it compares with the one before. */
export function headlines(d: Dataset, m: Metrics): Headline[] {
  const out: Headline[] = [];
  const cash = d.cash.at(-1);
  if (cash) {
    const before = d.cash.at(-2);
    const delta = before ? cash.closing - before.closing : null;
    out.push({ id: "bani", value: cash.closing, month: cash.month, delta, deltaUnit: "money", good: delta == null || delta === 0 ? null : delta > 0 });
  }
  const last = m.monthly.at(-1);
  if (last) {
    const before = m.monthly.at(-2);
    const pct = (now: number, was: number | undefined) => (was != null && was > 0 ? ((now - was) / was) * 100 : null);
    const sales = pct(last.revenue, before?.revenue);
    const costs = pct(last.costs, before?.costs);
    const left = before ? last.result - before.result : null;
    out.push({ id: "vanzari", value: last.revenue, month: last.month, delta: sales, deltaUnit: "pct", good: sales == null || sales === 0 ? null : sales > 0 });
    out.push({ id: "cheltuieli", value: last.costs, month: last.month, delta: costs, deltaUnit: "pct", good: costs == null || costs === 0 ? null : costs < 0 });
    out.push({ id: "profit", value: last.result, month: last.month, delta: left, deltaUnit: "money", good: left == null || left === 0 ? null : left > 0 });
  }
  return out;
}
