// All texts live in /lang/en.json and /lang/ro.json. raza/lang.py reads the same files for Excel.
const KEY = "search.lang";
const texts = {};
export let lang = "en";

export async function loadTexts() {
  await Promise.all(["en", "ro"].map(async (l) => (texts[l] = await (await fetch(`/lang/${l}.json`)).json())));
  const saved = localStorage.getItem(KEY);
  setLang(texts[saved] ? saved : navigator.language.startsWith("ro") ? "ro" : "en");
}

export function setLang(l) {
  lang = l;
  localStorage.setItem(KEY, l);
  document.documentElement.lang = l;
}

/** t("companies", {n: 3}) -> "3 companies" / "3 firme" */
export function t(key, values = {}) {
  let text = texts[lang]?.[key];
  if (text && typeof text === "object") text = text[new Intl.PluralRules(lang).select(values.n)] ?? text.other;
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? "");
}

export const decimal = (n) => n.toFixed(1).replace(".", lang === "ro" ? "," : ".");

/** "google_refused|detail" -> a sentence */
export function problem(code) {
  const [name, ...detail] = String(code || "unknown").split("|");
  const text = t(`err_${name}`, { detail: detail.join("|") });
  return text === `err_${name}` ? t("err_unknown") : text;
}

// Kinds of companies are stored by their English name and shown in the current language.
const kinds = new Map();
export function learnKinds(industries) {
  industries.forEach((i) => i.kinds.forEach((k) => kinds.set(k.en, k)));
}
export const typeName = (what) => kinds.get(what)?.[lang] ?? what;
/** Every way a searched kind can be written: for highlighting it in a company's own words. */
export const typeWords = (what) => Object.values(kinds.get(what) ?? { what });

export const countryName = (code, l = lang) => new Intl.DisplayNames([l], { type: "region" }).of(code);
export const areaName = (a) => (a.region?.startsWith("C-") ? countryName(a.region.slice(2)) : a.name || t("where_point"));
