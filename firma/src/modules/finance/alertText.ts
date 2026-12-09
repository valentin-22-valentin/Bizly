import { formatMoney, formatMonth, formatPct, type Lang } from "@/shared/i18n";
import type { Alert } from "./metrics";
import { S } from "./strings";

const MONEY = new Set(["amount", "monthly", "need", "have", "from", "to", "early", "late", "value", "usual"]);

/** Turns an alert's raw numbers into ready-to-read text for the chosen language. */
export function alertText(alert: Alert, lang: Lang, currency: string) {
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(alert.params)) {
    if (typeof v === "string") vars[k] = /^\d{4}-\d{2}$/.test(v) ? formatMonth(v, lang) : v;
    else if (MONEY.has(k)) vars[k] = formatMoney(v, lang, currency);
    else if (k === "pct") vars[k] = formatPct(v, lang);
    else vars[k] = String(Math.round(v));
  }
  const get = (suffix: "t" | "d" | "q") => {
    const pair = S[`a_${alert.id}_${suffix}`];
    const text = lang === "ro" ? pair[0] : pair[1];
    return text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
  };
  return { title: get("t"), detail: get("d"), question: get("q") };
}
