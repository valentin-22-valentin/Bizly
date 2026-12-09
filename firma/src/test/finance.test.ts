import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { beforeAll, describe, expect, it } from "vitest";

import { computeMetrics, type Metrics } from "@/modules/finance/metrics";
import { matchQuick, quickAnswer } from "@/modules/finance/answers";
import { askSearch, DETAIL_IDS, detailForAnswer, detailForChange, detailForFact, headlines } from "@/modules/finance/details";
import { accountantSheets, buildReport, reportHtml } from "@/modules/finance/reports";
import { formatMoney } from "@/shared/i18n";
import { buildFacts, parseAnswer } from "@/modules/finance/facts";
import { changeSummary, healthScore, lateClients } from "@/modules/finance/insights";
import { buildDataset, toNumber } from "@/modules/finance/parse/workbook";
import { buildAiContext, partnerNames, Pseudonymizer } from "@/modules/finance/privacy";
import type { Dataset, RawSheet } from "@/modules/finance/types";

function loadDemo(): RawSheet[] {
  const wb = XLSX.read(readFileSync(resolve(__dirname, "../../public/model.xlsx")), {
    cellDates: true,
  });
  return wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name]!, { header: 1, raw: true, defval: null }) as unknown[][],
  }));
}

let sheets: RawSheet[];
let d: Dataset;
let m: Metrics;
beforeAll(() => {
  sheets = loadDemo();
  d = buildDataset(sheets, "date_demo.xlsx");
  m = computeMetrics(d);
});

describe("Excel import (agreed data format)", () => {
  it("reads every sheet of the demo file", () => {
    expect(d.company).toBe("SC EXEMPLU DISTRIBUTIE SRL");
    expect(d.journal).toHaveLength(454);
    expect(d.trial).toHaveLength(25);
    expect(d.pnl).toHaveLength(12);
    expect(d.cash).toHaveLength(12);
    expect(d.journal[0]?.date).toBe("2025-01-01");
    expect(d.warnings.filter((w) => w.code !== "unknown_sheet")).toEqual([]);
  });

  it("rebuilds profit and cash from the journal when the summary sheets are missing", () => {
    const only = sheets.filter((s) => /Jurnal|Balanta/.test(s.name));
    const derived = buildDataset(only, "x.xlsx");
    expect(derived.found.pnl).toBe("journal");
    expect(computeMetrics(derived).revenue).toBe(2743000);
    expect(computeMetrics(derived).cogs).toBe(1700660);
    expect(derived.cash[11]?.closing).toBeCloseTo(177441.73, 1);
  });

  it("understands Romanian and English number formats typed as text", () => {
    expect(toNumber("1.234,56")).toBe(1234.56);
    expect(toNumber("1,234.56")).toBe(1234.56);
    expect(toNumber("(500)")).toBe(-500);
  });
});

describe("Indicators computed locally", () => {
  it("matches the demo year: sales, gross margin, result, cash", () => {
    expect(m.revenue).toBe(2743000);
    expect(m.grossMargin).toBe(1042340);
    expect(m.grossMarginPct).toBeCloseTo(38, 5);
    expect(m.result).toBe(-421560);
    expect(m.cash?.closing).toBeCloseTo(-262258.27, 2);
    expect(m.cash?.firstNegativeMonth).toBe("2025-03");
  });

  it("flags a loss and negative cash as serious", () => {
    const ids = m.alerts.filter((a) => a.severity === "high").map((a) => a.id);
    expect(ids).toContain("loss");
    expect(ids).toContain("cash_negative");
    expect(m.health).toBe("bad");
  });
});

describe("Data protection before calling the AI", () => {
  it("sends only aggregates: no journal lines, no real names", () => {
    const pz = new Pseudonymizer(partnerNames(d));
    const payload = JSON.stringify(buildAiContext(d, m, pz));
    expect(payload).not.toContain("EXEMPLU");
    expect(payload).not.toContain("Clienti diversi");
    expect(payload).not.toContain("Furnizori diversi");
    expect(payload).not.toContain("Extras bancar");
    expect(payload).toContain("Firma_A");
    expect(payload).toContain("Client_01");
  });

  it("replaces names and tax ids with codes and restores them in the answer", () => {
    const pz = new Pseudonymizer({
      company: "SC Florăria Ana SRL",
      clients: ["Hotel Central SA"],
      suppliers: [],
      others: [],
    });
    const question = "Cât ne datorează Hotel Central SA (RO12345678), firmei SC Florăria Ana SRL?";
    const sent = pz.encode(question);
    expect(sent).toBe("Cât ne datorează Client_01 (CUI_01), firmei Firma_A?");
    expect(pz.decode(sent)).toBe(question);
  });
});

describe("Health score (one number from 0 to 100)", () => {
  it("is low and points at the money when the account is below zero and the year ends in a loss", () => {
    const h = healthScore(m);
    expect(Number.isInteger(h.score)).toBe(true);
    expect(h.score).toBeGreaterThanOrEqual(0);
    expect(h.score).toBeLessThan(50);
    expect(h.band).toBe("bad");
    expect(h.focus).toBe("cash");
  });

  it("gives 100 and no warning to a profitable business with money in the bank and clients who pay on time", () => {
    const healthy: Metrics = {
      ...m,
      resultPct: 15,
      revenueGrowthPct: 12,
      collectionDays: 25,
      paymentDays: 30,
      cash: { ...m.cash!, closing: m.cash!.totalOut },
    };
    expect(healthScore(healthy)).toEqual({ score: 100, band: "good", focus: "none" });
  });

  it("names the weakest area: slow-paying clients", () => {
    const slow: Metrics = {
      ...m,
      resultPct: 15,
      revenueGrowthPct: 12,
      collectionDays: 110,
      paymentDays: 30,
      cash: { ...m.cash!, closing: m.cash!.totalOut },
    };
    const h = healthScore(slow);
    expect(h.focus).toBe("clients");
    expect(h.score).toBe(87);
  });
});

describe("What changed lately", () => {
  it("uses the latest month when the file has one posting per month", () => {
    const c = changeSummary(d, m)!;
    expect(c.mode).toBe("month");
    expect(c.from).toBe("2025-12");
    const kinds = c.items.map((i) => i.kind);
    expect(kinds).toContain("sales_up");
    expect(kinds).toContain("loss_smaller");
    expect(kinds).toContain("late_client");
    expect(c.items.find((i) => i.kind === "unusual_expense")?.params).toMatchObject({ label: "Marketing", value: 13000 });
  });

  it("uses the last seven days when the file has day-by-day entries", () => {
    const line = (date: string, account: string, side: "D" | "C", amount: number, partner: string | null = null) => ({
      note: "1", date, docType: "x", description: "x", partner, account, amount, side,
    });
    const journal = [];
    for (let day = 1; day <= 35; day++) {
      const date = `2025-03-${String(day).padStart(2, "0")}`.replace("2025-03-32", "2025-04-01").replace("2025-03-33", "2025-04-02").replace("2025-03-34", "2025-04-03").replace("2025-03-35", "2025-04-04");
      journal.push(line(date, "707", "C", day > 28 ? 3000 : 1000));
      journal.push(line(date, "623", "D", day > 28 ? 900 : 100));
    }
    journal.push(line("2025-01-10", "4111", "D", 5000, "Hotel Central SA"));
    const daily: Dataset = { ...d, journal };
    const c = changeSummary(daily, m)!;
    expect(c.mode).toBe("week");
    expect(c.from).toBe("2025-03-29");
    expect(c.to).toBe("2025-04-04");
    expect(c.items.find((i) => i.kind === "sales_up")?.params).toMatchObject({ now: 21000, usual: 7000 });
    expect(c.items.find((i) => i.kind === "unusual_expense")?.params).toMatchObject({ value: 6300, usual: 700 });
    expect(c.items.find((i) => i.kind === "late_client")?.params).toEqual({ name: "Hotel Central SA", amount: 5000, days: 84 });
  });

  it("treats payments as settling the oldest invoices first", () => {
    const base = { note: "1", docType: "x", description: "x", partner: "Hotel Central SA", account: "4111" };
    const journal = [
      { ...base, date: "2025-01-10", amount: 1000, side: "D" as const },
      { ...base, date: "2025-03-01", amount: 2000, side: "D" as const },
      { ...base, date: "2025-03-05", amount: 1000, side: "C" as const },
    ];
    expect(lateClients({ ...d, journal }, "2025-03-20")).toEqual([]);
    expect(lateClients({ ...d, journal }, "2025-04-20")).toEqual([{ name: "Hotel Central SA", amount: 2000, days: 50 }]);
  });
});

describe("Sources shown under each answer", () => {
  it("ties every figure to a sheet, an account and a period", () => {
    const facts = buildFacts(d, m);
    expect(facts.find((f) => f.id === "sales")).toMatchObject({ value: 2743000, sheet: "pnl", account: "707", from: "2025-01", to: "2025-12" });
    expect(facts.find((f) => f.id === "cash_now")).toMatchObject({ sheet: "cash", account: "5121", from: "2025-12", to: "2025-12" });
    expect(facts.find((f) => f.label[0] === "Chirii")).toMatchObject({ value: 144000, account: "612" });
    expect(new Set(facts.map((f) => f.id)).size).toBe(facts.length);
  });

  it("reads the sources and chart an AI answer cites, hides the tags and ignores unknown ids", () => {
    const known = buildFacts(d, m).map((f) => f.id);
    const parsed = parseAnswer("Ai vândut bine.\n[[surse: sales, made_up, cash_now]] [[grafic: cash]]", known);
    expect(parsed).toEqual({ text: "Ai vândut bine.", facts: ["sales", "cash_now"], chart: "cash" });
    expect(parseAnswer("Ai vândut bine.\n[[surse: sa", known).text).toBe("Ai vândut bine.");
  });

  it("gives every ready-made answer a source that exists", () => {
    const facts = buildFacts(d, m);
    const ids = new Set(facts.map((f) => f.id));
    for (const id of ["health", "payroll", "costs", "clients", "next", "week"] as const) {
      const a = quickAnswer(id, d, m, facts, changeSummary(d, m), "ro");
      expect(a.content.length).toBeGreaterThan(0);
      expect(a.facts.length).toBeGreaterThan(0);
      for (const f of a.facts) expect(ids.has(f)).toBe(true);
    }
  });

  it("answers “can I pay salaries” with no when the account is below zero", () => {
    const a = quickAnswer("payroll", d, m, buildFacts(d, m), null, "ro");
    expect(a.content).toContain("**Nu, din banii firmei.**");
    expect(a.facts).toEqual(["cash_now", "payroll_month"]);
  });
});

describe("Every figure leads to a detail", () => {
  it("shows the latest month on the four big cards and treats rising spending as bad news", () => {
    const cards = headlines(d, m);
    expect(cards.map((c) => c.id)).toEqual(["bani", "vanzari", "cheltuieli", "profit"]);
    const last = m.monthly.at(-1)!;
    expect(cards.find((c) => c.id === "vanzari")!.value).toBe(last.revenue);
    expect(cards.find((c) => c.id === "bani")!.value).toBe(m.cash!.closing);

    const months = m.monthly.slice(0, 2).map((p, i) => ({ ...p, revenue: 100 + i * 50, costs: 80 + i * 40, result: 20 + i * 10 }));
    const up = headlines({ ...d, cash: [] }, { ...m, monthly: months });
    expect(up.find((c) => c.id === "vanzari")).toMatchObject({ delta: 50, deltaUnit: "pct", good: true });
    expect(up.find((c) => c.id === "cheltuieli")).toMatchObject({ delta: 50, deltaUnit: "pct", good: false });
    expect(up.find((c) => c.id === "profit")).toMatchObject({ delta: 10, deltaUnit: "money", good: true });
  });

  it("sends each answer, source and change to the detail of its own subject", () => {
    expect(detailForAnswer({ chart: "cash", facts: ["sales"] })).toBe("bani");
    expect(detailForAnswer({ facts: ["client_1"] })).toBe("clienti");
    expect(detailForAnswer({ facts: [] })).toBeNull();
    for (const f of buildFacts(d, m)) expect(DETAIL_IDS).toContain(detailForFact(f.id));
    expect(detailForFact("cost_2")).toBe("cheltuieli");
    expect(detailForFact("next_cash")).toBe("urmeaza");
    expect(detailForChange("late_client")).toBe("clienti");
  });

  it("opens the conversation on the subject: a ready answer where one exists, else a question", () => {
    expect(askSearch("cheltuieli", "ro")).toEqual({ quick: "costs" });
    expect(askSearch("vanzari", "ro").q).toMatch(/vânzări/);
  });
});

describe("Questions typed without an assistant key", () => {
  it("answers the common ones from the local figures", () => {
    expect(matchQuick("Am bani de salarii luna asta?")).toBe("payroll");
    expect(matchQuick("cine îmi datorează bani")).toBe("clients");
    expect(matchQuick("Pe ce cheltuiesc cel mai mult?")).toBe("costs");
    expect(matchQuick("Cum stă firma mea?")).toBe("health");
    expect(matchQuick("Ce părere ai despre un credit nou?")).toBeNull();
  });
});

describe("Reports to download", () => {
  it("builds the monthly report for the latest month and the yearly one for the whole period", () => {
    const monthly = buildReport("monthly", d, m, changeSummary(d, m), "ro");
    expect(monthly.title).toContain("dec. 2025");
    expect(monthly.sections[0]!.lines![0]).toContain(formatMoney(m.monthly.at(-1)!.revenue, "ro"));
    const annual = buildReport("annual", d, m, null, "ro");
    expect(annual.sections[0]!.lines![0]).toContain("2.743.000");
    expect(annual.sections.find((s) => s.table?.rows.length === m.monthly.length)).toBeTruthy();
  });

  it("escapes names from the file in the downloaded page", () => {
    const html = reportHtml({ title: "<script>x</script>", subtitle: "A & B", footer: "", sections: [] }, "ro");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("A &amp; B");
  });

  it("gives the accountant one table per subject, with numbers kept as numbers", () => {
    const sheets = accountantSheets(d, m, "ro");
    expect(sheets.map((s) => s.name)).toEqual(["Luni", "Bani in cont", "Clienti", "Furnizori", "Cheltuieli"]);
    expect(sheets[0]!.rows[1]![1]).toBe(m.monthly[0]!.revenue);
  });
});
