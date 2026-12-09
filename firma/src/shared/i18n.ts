import { useCallback } from "react";
import { createStore } from "./persist";

export type Lang = "ro" | "en";
/** Every text is a [Romanian, English] pair, so the two languages can never drift apart. */
export type Pair = readonly [string, string];
export type Dict = Record<string, Pair>;

/** The same key as in web/js/i18n.js. */
const KEY = "search.lang";
export const langStore = createStore<Lang>(KEY, "ro", {
  read: () => {
    const saved = localStorage.getItem(KEY);
    return saved === "ro" || saved === "en" ? saved : undefined;
  },
  write: (lang) => localStorage.setItem(KEY, lang),
});

export function useLang(): Lang {
  return langStore.use();
}

export function pick(pair: Pair, lang: Lang): string {
  return lang === "ro" ? pair[0] : pair[1];
}

export function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** `const t = useT(STRINGS)` then `t("key", { n: 3 })`. */
export function useT<D extends Dict>(dict: D) {
  const lang = useLang();
  return useCallback(
    (key: keyof D, vars?: Record<string, string | number>) => {
      const pair = dict[key] as Pair;
      return fill(pick(pair, lang), vars);
    },
    [dict, lang],
  );
}

export function locale(lang: Lang): string {
  return lang === "ro" ? "ro-RO" : "en-GB";
}

export function formatMoney(value: number, lang: Lang, currency = "RON"): string {
  const n = new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 0 }).format(Math.round(value));
  const unit = currency === "RON" ? (lang === "ro" ? "lei" : "RON") : currency;
  return `${n} ${unit}`;
}

export function formatNumber(value: number, lang: Lang, digits = 0): string {
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: digits }).format(value);
}

export function formatPct(value: number, lang: Lang): string {
  return `${formatNumber(value, lang, 1)}%`;
}

/** "2025-03" -> "mar. 2025" */
export function formatMonth(month: string, lang: Lang, short = false): string {
  const [y, m] = month.split("-");
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale(lang), {
    month: "short",
    ...(short ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(date);
}
