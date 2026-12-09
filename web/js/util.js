import { lang, problem, t } from "./i18n.js";

/** h("div.cls", {onclick, title}, child, "text") builds an element. Text is never parsed as HTML. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(" ");
  if (props != null && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && !key.startsWith("aria")) el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c || c === 0).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

export async function api(path, method = "GET", body) {
  let resp;
  try {
    resp = await fetch(path, {
      method,
      body: body && JSON.stringify(body),
      headers: body ? { "Content-Type": "application/json" } : {},
    });
  } catch {
    throw new Error(problem("offline"));
  }
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 401) {
    location.reload(); // logged out meanwhile: start over at the login page
    return new Promise(() => {});
  }
  if (!resp.ok) throw Object.assign(new Error(problem(data?.error)), { status: resp.status, code: data?.error });
  return data;
}

let toastTimer;
export function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ""), 5000);
}

/** Lower case without accents, for searching. */
export const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Only real web links get into href. */
export const webUrl = (s) => (/^https?:\/\//i.test(s || "") ? s : null);

export function when(iso) {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  const time = d.toLocaleTimeString(lang === "ro" ? "ro" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return t("today", { time });
  if (days === 1) return t("yesterday", { time });
  return d.toLocaleDateString(lang === "ro" ? "ro" : "en-GB", { year: "numeric", month: "long", day: "numeric" });
}

export function showQuota({ used, limit }) {
  document.getElementById("quota").textContent = t("quota", { n: Math.max(0, limit - used) });
}
