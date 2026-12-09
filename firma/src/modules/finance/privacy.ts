/**
 * Data protection before anything leaves the browser:
 *  1. buildAiContext() contains only aggregated figures (never journal lines);
 *  2. Pseudonymizer swaps real names / tax ids for codes and swaps them back in the answer.
 * The code <-> name table lives only in memory in this browser.
 */
import { buildFacts } from "./facts";
import { changeSummary } from "./insights";
import type { Metrics } from "./metrics";
import type { Dataset } from "./types";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const r0 = (n: number | null | undefined) => (n == null ? null : Math.round(n));
const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);

export interface PartnerNames {
  company: string | null;
  clients: string[];
  suppliers: string[];
  others: string[];
}

export function partnerNames(d: Dataset): PartnerNames {
  const clients = new Set<string>();
  const suppliers = new Set<string>();
  const others = new Set<string>();
  for (const l of d.journal) {
    if (!l.partner) continue;
    if (l.account.startsWith("411")) clients.add(l.partner);
    else if (l.account.startsWith("401")) suppliers.add(l.partner);
    else others.add(l.partner);
  }
  for (const c of clients) {
    suppliers.delete(c);
    others.delete(c);
  }
  for (const s of suppliers) others.delete(s);
  return { company: d.company, clients: [...clients], suppliers: [...suppliers], others: [...others] };
}

const PATTERNS: { prefix: string; re: RegExp }[] = [
  { prefix: "IBAN", re: /\b[A-Z]{2}\d{2}[A-Z]{4}[A-Z0-9]{12,26}\b/g },
  { prefix: "Email", re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { prefix: "CUI", re: /\bRO\s?\d{2,10}\b|\b(?:CUI|CIF)[\s:]*\d{2,10}\b/gi },
  { prefix: "CNP", re: /\b[1-8]\d{12}\b/g },
  { prefix: "Telefon", re: /(?:\+40|\b0)7\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b/g },
];

export class Pseudonymizer {
  private toCode = new Map<string, string>();
  private toReal = new Map<string, string>();
  private counters = new Map<string, number>();

  constructor(names: PartnerNames) {
    if (names.company) this.add(names.company, "Firma_A");
    names.clients.forEach((n) => this.add(n, this.next("Client")));
    names.suppliers.forEach((n) => this.add(n, this.next("Furnizor")));
    names.others.forEach((n) => this.add(n, this.next("Partener")));
  }

  private next(prefix: string): string {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return `${prefix}_${String(n).padStart(2, "0")}`;
  }

  private add(real: string, code: string) {
    const key = real.trim();
    if (!key || this.toCode.has(key.toLowerCase())) return;
    this.toCode.set(key.toLowerCase(), code);
    this.toReal.set(code, key);
  }

  code(real: string): string {
    return this.toCode.get(real.trim().toLowerCase()) ?? real;
  }

  /** Real names and identifiers -> codes. */
  encode(text: string): string {
    let out = text;
    const names = [...this.toReal.values()].sort((a, b) => b.length - a.length);
    for (const name of names) {
      out = out.replace(new RegExp(escapeRe(name), "gi"), this.code(name));
    }
    for (const { prefix, re } of PATTERNS) {
      out = out.replace(re, (match) => {
        const known = this.toCode.get(match.toLowerCase());
        if (known) return known;
        const code = this.next(prefix);
        this.add(match, code);
        return code;
      });
    }
    return out;
  }

  /** Codes -> real names, for showing the answer to the user. */
  decode(text: string): string {
    let out = text;
    const codes = [...this.toReal.keys()].sort((a, b) => b.length - a.length);
    for (const code of codes) {
      out = out.replace(new RegExp(`\\b${escapeRe(code)}\\b`, "g"), this.toReal.get(code) ?? code);
    }
    return out;
  }

  table(): { code: string; real: string }[] {
    return [...this.toReal.entries()].map(([code, real]) => ({ code, real }));
  }
}


/** The only data the AI ever receives: totals and monthly aggregates. */
export function buildAiContext(d: Dataset, m: Metrics, pz: Pseudonymizer) {
  const partner = (p: { name: string; invoiced: number; settled: number; balance: number }) => ({
    name: pz.code(p.name),
    invoiced: r0(p.invoiced),
    paid: r0(p.settled),
    outstanding: r0(p.balance),
  });
  return {
    company: d.company ? pz.code(d.company) : "Firma_A",
    period: d.period,
    currency: d.currency,
    totals: {
      revenue: r0(m.revenue),
      costOfGoodsSold: r0(m.cogs),
      grossMargin: r0(m.grossMargin),
      grossMarginPct: r1(m.grossMarginPct),
      operatingExpenses: r0(m.opex),
      operatingResult: r0(m.result),
      operatingResultPct: r1(m.resultPct),
      averageMonthlyRevenue: r0(m.avgMonthlyRevenue),
      breakEvenMonthlyRevenue: r0(m.breakEvenMonthlyRevenue),
      revenueGrowthFirstToLastMonthPct: r1(m.revenueGrowthPct),
    },
    expenseCategories: m.categories.map((c) => ({
      name: c.label,
      total: r0(c.total),
      shareOfRevenuePct: r1(c.share),
    })),
    monthly: d.pnl.slice(-24).map((p) => ({
      month: p.month,
      revenue: r0(p.revenue),
      costOfGoodsSold: r0(p.cogs),
      grossMargin: r0(p.grossMargin),
      expenses: Object.fromEntries(Object.entries(p.expenses).map(([k, v]) => [k, r0(v)])),
      operatingResult: r0(p.result),
    })),
    cashFlow: d.cash.slice(-24).map((c) => ({
      month: c.month,
      moneyIn: r0(c.inflows),
      moneyOut: Object.fromEntries(Object.entries(c.outflows).map(([k, v]) => [k, r0(v)])),
      net: r0(c.net),
      cashAtMonthEnd: r0(c.closing),
    })),
    cashSummary: m.cash && {
      cashNow: r0(m.cash.closing),
      lowestCash: r0(m.cash.lowest),
      lowestCashMonth: m.cash.lowestMonth,
      monthsWithNegativeCash: m.cash.negativeMonths,
      averageMonthlyNet: r0(m.cash.avgNet),
    },
    balanceSheet: d.balance.slice(0, 40).map((b) => ({ item: b.label, value: r0(b.value) })),
    workingCapital: {
      receivablesFromClients: r0(m.position.receivables),
      payablesToSuppliers: r0(m.position.payables),
      inventory: r0(m.position.inventory),
      bankLoans: r0(m.position.loans),
      daysToCollectFromClients: r0(m.collectionDays),
      daysToPaySuppliers: r0(m.paymentDays),
      daysOfInventory: r0(m.inventoryDays),
    },
    clients: m.clients.slice(0, 15).map(partner),
    suppliers: m.suppliers.slice(0, 15).map(partner),
    unusualExpenses: m.unusual.slice(0, 8).map((u) => ({
      month: u.month,
      category: u.label,
      value: r0(u.value),
      usualValue: r0(u.usual),
      abovePct: r1(u.pct),
    })),
    trendForecastNext3Months: m.forecast.map((f) => ({
      month: f.month,
      revenue: r0(f.revenue),
      operatingResult: r0(f.result),
      netCash: r0(f.net),
      cashAtMonthEnd: r0(f.closing),
    })),
    /** Figures the answer may cite as its source: [[surse: id, id]]. */
    facts: buildFacts(d, m).map((f) => ({
      id: f.id,
      what: f.partner ? `${f.label[1]} ${pz.code(f.partner)}` : f.label[1],
      value: f.unit === "money" ? r0(f.value) : r1(f.value),
      unit: f.unit,
      period: f.from === f.to ? f.from : `${f.from}..${f.to}`,
    })),
    latestChanges: latestChanges(d, m, pz),
    automaticFindings: m.alerts.map((a) => ({ finding: a.id, severity: a.severity })),
  };
}

function latestChanges(d: Dataset, m: Metrics, pz: Pseudonymizer) {
  const summary = changeSummary(d, m);
  if (!summary) return null;
  return {
    comparedWith: summary.mode === "week" ? "the four weeks before" : "the three months before",
    from: summary.from,
    to: summary.to,
    items: summary.items.map((c) => ({
      what: c.kind,
      ...Object.fromEntries(
        Object.entries(c.params).map(([k, v]) => [k, typeof v === "number" ? r0(v) : k === "name" ? pz.code(v) : v]),
      ),
    })),
  };
}

export type AiContext = ReturnType<typeof buildAiContext>;
