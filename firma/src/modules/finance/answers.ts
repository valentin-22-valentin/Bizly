/** Ready-made answers to the suggested questions, written from the local figures (no AI needed). */
import { fill, formatMoney, formatMonth, formatNumber, formatPct, pick, type Lang } from "@/shared/i18n";
import { alertText } from "./alertText";
import type { ChartId, Fact } from "./facts";
import { healthScore, payrollMonthly, type Change, type ChangeSummary, type HealthScore } from "./insights";
import type { Metrics } from "./metrics";
import { S } from "./strings";
import type { Dataset } from "./types";

export const QUICK_IDS = ["health", "payroll", "costs", "clients", "next", "week"] as const;
export type QuickId = (typeof QUICK_IDS)[number];

const MATCH: [QuickId, RegExp][] = [
  ["payroll", /salari|salary|salaries|payroll|wage/],
  ["clients", /dator|incas|restan|neplat|owe|collect|unpaid/],
  ["costs", /cheltui|cost|se duc|unde.*bani|spend|where.*money/],
  ["next", /urmato|viitor|prognoz|estim|next|forecast|future/],
  ["week", /schimbat|noutat|changed|what.?s new/],
  ["health", /cum sta|cum merge|situati|sanatat|scor|how is|how are|health|score|doing/],
];

/** The ready-made answer that fits a typed question, so common questions work with no assistant key. */
export function matchQuick(question: string): QuickId | null {
  const q = question.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return MATCH.find(([, re]) => re.test(q))?.[0] ?? null;
}

export interface QuickAnswer {
  content: string;
  facts: string[];
  chart?: ChartId;
}

const MONEY = new Set(["now", "usual", "amount", "value"]);

export function focusText(h: HealthScore, lang: Lang): string {
  return pick(h.focus === "none" ? S[`f_none_${h.band}`] : S[`f_${h.focus}`], lang);
}

export function changeText(c: Change, lang: Lang, currency: string): string {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.params)) {
    if (typeof v === "string") vars[k] = v;
    else if (MONEY.has(k)) vars[k] = formatMoney(v, lang, currency);
    else if (k === "pct") vars[k] = formatPct(v, lang);
    else vars[k] = String(Math.round(v));
  }
  return fill(pick(S[`c_${c.kind}`], lang), vars);
}

/** "dec. 2025", "ian. 2025 – dec. 2025" or "25 – 31 dec. 2025". */
export function formatPeriod(from: string, to: string, lang: Lang): string {
  if (from.length <= 7) return from === to ? formatMonth(from, lang) : `${formatMonth(from, lang)} – ${formatMonth(to, lang)}`;
  const day = (iso: string, withYear: boolean) =>
    new Intl.DateTimeFormat(lang === "ro" ? "ro-RO" : "en-GB", {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(`${iso}T00:00:00Z`));
  return from === to ? day(to, true) : `${day(from, false)} – ${day(to, true)}`;
}

export function quickAnswer(
  id: QuickId,
  d: Dataset,
  m: Metrics,
  facts: Fact[],
  changes: ChangeSummary | null,
  lang: Lang,
): QuickAnswer {
  const t = (key: keyof typeof S, vars?: Record<string, string | number>) => fill(pick(S[key], lang), vars);
  const money = (v: number) => formatMoney(v, lang, d.currency);
  const have = (...ids: string[]) => ids.filter((x) => facts.some((f) => f.id === x));
  const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join("\n");

  switch (id) {
    case "health": {
      const h = healthScore(m);
      const alerts = m.alerts.slice(0, 3).map((a) => {
        const text = alertText(a, lang, d.currency);
        return `**${text.title}.** ${text.detail}`;
      });
      return {
        content: [
          t("an_health", { score: h.score, focus: focusText(h, lang) }),
          t("an_healthNums", { sold: money(m.revenue), spent: money(m.cogs + m.opex) }),
          bullets(alerts),
        ].join("\n\n"),
        facts: have("score", "sales", "result", "cash_now"),
        chart: "sales",
      };
    }
    case "payroll": {
      const payroll = payrollMonthly(d);
      if (payroll <= 0) return { content: t("an_payNoPayroll"), facts: [] };
      const vars = { payroll: money(payroll) };
      if (!m.cash) return { content: t("an_payNoCash", vars), facts: have("payroll_month") };
      const cash = m.cash.closing;
      const content =
        cash >= payroll
          ? t("an_payYes", { ...vars, cash: money(cash), months: formatNumber(cash / payroll, lang, 1) })
          : cash > 0
            ? t("an_payPart", { ...vars, cash: money(cash), gap: money(payroll - cash) })
            : t("an_payNo", { ...vars, minus: money(-cash) });
      return { content, facts: have("cash_now", "payroll_month"), chart: "cash" };
    }
    case "costs": {
      const rows = [{ id: "goods", label: t("goods"), total: m.cogs }, ...m.categories.map((c, i) => ({ id: `cost_${i + 1}`, label: c.label, total: c.total }))]
        .filter((r) => r.total > 0)
        .sort((a, b) => b.total - a.total)
        .slice(0, 4);
      const lines = rows.map((r, i) =>
        `${i + 1}. ${t("an_costLine", { label: r.label, amount: money(r.total), pct: formatPct(m.revenue ? (r.total / m.revenue) * 100 : 0, lang) })}`,
      );
      return { content: `${t("an_costs")}\n\n${lines.join("\n")}`, facts: have(...rows.map((r) => r.id)), chart: "costs" };
    }
    case "clients": {
      const owing = m.clients.filter((c) => c.balance > 0).slice(0, 5);
      const total = m.position.receivables ?? owing.reduce((a, c) => a + c.balance, 0);
      if (total <= 0 && !owing.length) return { content: t("an_clientsNone"), facts: [] };
      const parts = [t("an_clients", { amount: money(total) })];
      if (owing.length) parts.push(bullets(owing.map((c) => `**${c.name}** — ${money(c.balance)}`)));
      if (m.collectionDays != null) parts.push(t("an_clientsDays", { days: Math.round(m.collectionDays) }));
      return {
        content: parts.join("\n\n"),
        facts: have("to_collect", ...owing.map((_, i) => `client_${i + 1}`), "collect_days").slice(0, 5),
        ...(owing.length ? { chart: "clients" as const } : {}),
      };
    }
    case "next": {
      if (!m.forecast.length) return { content: t("noForecast"), facts: [] };
      const lines = m.forecast.map(
        (f) =>
          t(f.result < 0 ? "an_nextLineLoss" : "an_nextLine", {
            month: formatMonth(f.month, lang),
            sales: money(f.revenue),
            left: money(Math.abs(f.result)),
          }) +
          (f.closing == null
            ? ""
            : t(f.closing < 0 ? "an_nextBankMinus" : "an_nextBank", { bank: money(Math.abs(f.closing)) })),
      );
      return {
        content: `${t("an_next")}\n\n${bullets(lines)}`,
        facts: have("next_sales", "next_cash", "avg_sales", "break_even"),
        chart: "forecast",
      };
    }
    case "week": {
      if (!changes) return { content: t("c_quiet"), facts: [] };
      return {
        content: `${t("an_week", { period: formatPeriod(changes.from, changes.to, lang) })}\n\n${bullets(
          changes.items.map((c) => changeText(c, lang, d.currency)),
        )}`,
        facts: have("sales_last", "result_last", "cash_now", "to_collect"),
      };
    }
  }
}
