/** The downloadable reports, built in the browser from the local figures (no AI, nothing sent anywhere). */
import { fill, formatMoney, formatMonth, formatPct, pick, type Dict, type Lang } from "@/shared/i18n";
import { alertText } from "./alertText";
import { changeText, focusText } from "./answers";
import { headlines } from "./details";
import { healthScore, type ChangeSummary } from "./insights";
import type { Metrics } from "./metrics";
import type { Dataset } from "./types";

const R = {
  monthly: ["Raport lunar — {month}", "Monthly report — {month}"],
  annual: ["Raport anual", "Yearly report"],
  short: ["Pe scurt", "In short"],
  sold: ["Ai vândut: {v}", "You sold: {v}"],
  spent: ["Ai cheltuit: {v}", "You spent: {v}"],
  kept: ["Ți-a rămas: {v}", "You kept: {v}"],
  lost: ["Ai ieșit în pierdere cu: {v}", "You lost: {v}"],
  bank: ["Bani în cont la sfârșit: {v}", "Money in the bank at the end: {v}"],
  toCollect: ["De încasat de la clienți: {v}", "To collect from clients: {v}"],
  toPay: ["De plătit furnizorilor: {v}", "To pay to suppliers: {v}"],
  score: ["Sănătatea firmei: {score} din 100 — {focus}", "Business health: {score} out of 100 — {focus}"],
  versus: ["Față de luna dinainte", "Compared with the month before"],
  up: ["{label}: mai mult cu {v}", "{label}: up by {v}"],
  down: ["{label}: mai puțin cu {v}", "{label}: down by {v}"],
  h_bani: ["Bani în cont", "Money in the bank"],
  h_vanzari: ["Vânzări", "Sales"],
  h_cheltuieli: ["Cheltuieli", "Spending"],
  h_profit: ["Ce a rămas", "What was left"],
  changed: ["Ce s-a schimbat", "What changed"],
  where: ["Pe ce s-au dus banii", "Where the money went"],
  byMonth: ["Lună de lună", "Month by month"],
  know: ["Ce trebuie să știi", "What you need to know"],
  owing: ["Clienți care mai au de plătit", "Clients who still owe you"],
  month: ["Luna", "Month"],
  sales: ["Vânzări", "Sales"],
  goods: ["Marfa vândută", "Goods sold"],
  other: ["Alte cheltuieli", "Other spending"],
  left: ["Rămas", "Left over"],
  category: ["Categorie", "Category"],
  amount: ["Sumă", "Amount"],
  share: ["Din vânzări", "Share of sales"],
  client: ["Client", "Client"],
  supplier: ["Furnizor", "Supplier"],
  invoiced: ["Facturat", "Invoiced"],
  settled: ["Plătit", "Paid"],
  remaining: ["Rămas de plată", "Still to pay"],
  moneyIn: ["Bani intrați", "Money in"],
  moneyOut: ["Bani ieșiți", "Money out"],
  atEnd: ["În cont la sfârșitul lunii", "In the bank at month end"],
  sheetMonths: ["Luni", "Months"],
  sheetBank: ["Bani in cont", "Bank"],
  sheetClients: ["Clienti", "Clients"],
  sheetSuppliers: ["Furnizori", "Suppliers"],
  sheetCosts: ["Cheltuieli", "Spending"],
  madeFrom: ["Făcut din fișierul {file}.", "Made from the file {file}."],
} satisfies Dict;

export type ReportKind = "monthly" | "annual";
export interface ReportSection {
  heading: string;
  lines?: string[];
  table?: { head: string[]; rows: string[][] };
}
export interface Report {
  title: string;
  subtitle: string;
  footer: string;
  sections: ReportSection[];
}

export function buildReport(kind: ReportKind, d: Dataset, m: Metrics, changes: ChangeSummary | null, lang: Lang): Report {
  const t = (key: keyof typeof R, vars?: Record<string, string | number>) => fill(pick(R[key], lang), vars);
  const money = (v: number) => formatMoney(v, lang, d.currency);
  const result = (v: number) => (v < 0 ? t("lost", { v: money(-v) }) : t("kept", { v: money(v) }));
  const company = d.company ?? "";
  const footer = t("madeFrom", { file: d.fileName });
  const sections: ReportSection[] = [];

  if (kind === "monthly") {
    const last = m.monthly.at(-1);
    const month = last?.month ?? "";
    const cash = d.cash.find((c) => c.month === month);
    if (last) {
      sections.push({
        heading: t("short"),
        lines: [
          t("sold", { v: money(last.revenue) }),
          t("spent", { v: money(last.costs) }),
          result(last.result),
          ...(cash ? [t("bank", { v: money(cash.closing) })] : []),
        ],
      });
    }
    const versus = headlines(d, m).flatMap((h) =>
      h.delta == null || h.delta === 0
        ? []
        : [
            t(h.delta > 0 ? "up" : "down", {
              label: t(`h_${h.id}`),
              v: h.deltaUnit === "pct" ? formatPct(Math.abs(h.delta), lang) : money(Math.abs(h.delta)),
            }),
          ],
    );
    if (versus.length) sections.push({ heading: t("versus"), lines: versus });
    if (changes?.items.length) {
      sections.push({ heading: t("changed"), lines: changes.items.map((c) => changeText(c, lang, d.currency)) });
    }
    const pnl = d.pnl.find((p) => p.month === month);
    if (pnl) {
      const rows = [[t("goods"), pnl.cogs] as const, ...Object.entries(pnl.expenses)]
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1]);
      if (rows.length) {
        sections.push({ heading: t("where"), table: { head: [t("category"), t("amount")], rows: rows.map(([l, v]) => [l, money(v)]) } });
      }
    }
    return { title: t("monthly", { month: month ? formatMonth(month, lang) : "" }), subtitle: company, footer, sections };
  }

  const h = healthScore(m);
  sections.push({
    heading: t("short"),
    lines: [
      t("sold", { v: money(m.revenue) }),
      t("spent", { v: money(m.cogs + m.opex) }),
      result(m.result),
      ...(m.cash ? [t("bank", { v: money(m.cash.closing) })] : []),
      ...(m.position.receivables != null ? [t("toCollect", { v: money(m.position.receivables) })] : []),
      ...(m.position.payables != null ? [t("toPay", { v: money(m.position.payables) })] : []),
      ...(m.months.length ? [t("score", { score: h.score, focus: focusText(h, lang) })] : []),
    ],
  });
  if (m.alerts.length) {
    sections.push({
      heading: t("know"),
      lines: m.alerts.map((a) => {
        const text = alertText(a, lang, d.currency);
        return `${text.title}. ${text.detail}`;
      }),
    });
  }
  if (m.monthly.length) {
    sections.push({
      heading: t("byMonth"),
      table: {
        head: [t("month"), t("sales"), t("goods"), t("other"), t("left")],
        rows: m.monthly.map((p) => [formatMonth(p.month, lang), money(p.revenue), money(p.cogs), money(p.opex), money(p.result)]),
      },
    });
  }
  if (m.categories.length) {
    sections.push({
      heading: t("where"),
      table: {
        head: [t("category"), t("amount"), t("share")],
        rows: [
          [t("goods"), money(m.cogs), formatPct(m.revenue ? (m.cogs / m.revenue) * 100 : 0, lang)],
          ...m.categories.map((c) => [c.label, money(c.total), formatPct(c.share, lang)]),
        ],
      },
    });
  }
  const owing = m.clients.filter((c) => c.balance > 0);
  if (owing.length) {
    sections.push({ heading: t("owing"), table: { head: [t("client"), t("remaining")], rows: owing.map((c) => [c.name, money(c.balance)]) } });
  }
  return { title: t("annual"), subtitle: [company, d.period].filter(Boolean).join(" · "), footer, sections };
}

const esc = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** A self-contained page that opens in any browser and prints cleanly. */
export function reportHtml(r: Report, lang: Lang): string {
  const body = r.sections
    .map((s) => {
      const lines = s.lines?.length ? `<ul>${s.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "";
      const table = s.table
        ? `<table><thead><tr>${s.table.head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${s.table.rows
            .map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        : "";
      return `<h2>${esc(s.heading)}</h2>${lines}${table}`;
    })
    .join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(r.title)}</title><style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1a1a1a;margin:0;line-height:1.5;font-size:17px}
header{background:#ffd60a;padding:24px 20px}main{max-width:720px;margin:0 auto;padding:8px 20px 40px}
h1{margin:0;font-size:28px}header p{margin:4px 0 0}h2{font-size:20px;margin:28px 0 8px;border-bottom:2px solid #1a1a1a;padding-bottom:4px}
ul{padding-left:22px;margin:0}li{margin:6px 0}table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:right;padding:7px 8px;border-bottom:1px solid #ddd}th:first-child,td:first-child{text-align:left}
footer{margin-top:32px;color:#555;font-size:14px}.wrap{overflow-x:auto}
</style></head><body><header><h1>${esc(r.title)}</h1>${r.subtitle ? `<p>${esc(r.subtitle)}</p>` : ""}</header><main>${body}<footer>${esc(r.footer)}</footer></main></body></html>`;
}

export interface SheetData {
  name: string;
  rows: (string | number)[][];
}

/** The same figures as plain tables, for the accountant to open in Excel. */
export function accountantSheets(d: Dataset, m: Metrics, lang: Lang): SheetData[] {
  const t = (key: keyof typeof R) => pick(R[key], lang);
  const partners = (first: string, list: Metrics["clients"]) => [
    [first, t("invoiced"), t("settled"), t("remaining")],
    ...list.map((p) => [p.name, p.invoiced, p.settled, p.balance]),
  ];
  const sheets: SheetData[] = [
    {
      name: t("sheetMonths"),
      rows: [
        [t("month"), t("sales"), t("goods"), t("other"), t("left")],
        ...m.monthly.map((p) => [p.month, p.revenue, p.cogs, p.opex, p.result]),
      ],
    },
    {
      name: t("sheetBank"),
      rows: [
        [t("month"), t("moneyIn"), t("moneyOut"), t("atEnd")],
        ...d.cash.map((c) => [c.month, c.inflows, Object.values(c.outflows).reduce((a, b) => a + b, 0), c.closing]),
      ],
    },
    { name: t("sheetClients"), rows: partners(t("client"), m.clients) },
    { name: t("sheetSuppliers"), rows: partners(t("supplier"), m.suppliers) },
    {
      name: t("sheetCosts"),
      rows: [[t("category"), t("amount")], [t("goods"), m.cogs], ...m.categories.map((c) => [c.label, c.total])],
    },
  ];
  return sheets.filter((s) => s.rows.length > 1);
}
