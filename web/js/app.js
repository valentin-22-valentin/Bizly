import { api, h, showQuota, toast } from "./util.js";
import { lang, learnKinds, loadTexts, setLang, t } from "./i18n.js";
import { remember, send as sendDrafts } from "./drafts.js";
import { showForm } from "./form.js";
import { showResults } from "./results.js";
import { showHistory } from "./history.js";
import { showLogin } from "./login.js";
import { showPeopleForm, showProfile, showProfiles } from "./people.js";
import { mapSays } from "./small.js";
import * as map from "./map.js";

const main = document.getElementById("main");
const panel = document.getElementById("panel");
const detail = document.getElementById("detail");
const side = document.getElementById("side");
let config, leave, user, brand;
let chosen = false; // the language, on the login page

const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};

function labels() {
  document.querySelector(".logo img").alt = document.title = brand.name;
  document.getElementById("nav").setAttribute("aria-label", t("nav_label"));
  document.getElementById("mode").setAttribute("aria-label", t("mode_label"));
  document.querySelectorAll("#mode a").forEach((a) => a.replaceChildren(h("b", a.dataset.mode === "firma" ? t("mode_mine") : a.dataset.mode.toUpperCase()), h("span", t(`mode_${a.dataset.mode}`))));
  document.getElementById("map-open").textContent = t("map_open");
  document.getElementById("logout").textContent = t("logout");
  const button = document.getElementById("lang");
  button.setAttribute("aria-label", t("switch_language"));
  button.title = t("switch_language");
  button.querySelectorAll("span").forEach((s) => s.classList.toggle("on", s.dataset.lang === lang));
  map.label();
  if (config) showQuota(config.quota);
}

function route() {
  leave?.();
  leave = null;
  const first = brand.parts.includes(user.mode) ? user.mode : brand.parts[0];
  if (first === "firma") return location.replace("/firma/");
  const hash = location.hash || (first === "b2c" ? "#/people" : "#/");
  const result = hash.match(/^#\/search\/(\d+)(?:\/(\d+))?$/), profile = hash.match(/^#\/people\/(\d+|example)$/);
  const mode = /^#\/(people|profiles)/.test(hash) ? "b2c" : "b2b";
  const view = result || profile ? "results" : hash === "#/searches" || hash === "#/profiles" ? "list" : "new";
  main.dataset.view = view;
  delete main.dataset.map;
  const current = (a, on) => (on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.querySelectorAll("#mode a").forEach((a) => current(a, a.dataset.mode === mode));
  for (const [name, b2b, b2c, text] of [["new", "#/", "#/people", "people"], ["list", "#/searches", "#/profiles", "profiles"]]) {
    const a = document.querySelector(`[data-nav=${name}]`);
    a.href = mode === "b2b" ? b2b : b2c;
    a.textContent = t(`nav_${mode === "b2b" ? name : text}`);
    current(a, view === name);
  }
  document.getElementById("map-back").textContent = t(view === "new" ? "map_done" : "map_back");
  mapSays("");
  detail.hidden = true;
  panel.scrollTop = 0;
  if (result) leave = showResults(panel, detail, config, Number(result[1]), Number(result[2]), go);
  else if (profile) leave = showProfile(panel, config, profile[1], go);
  else if (view === "list") leave = (mode === "b2b" ? showHistory : showProfiles)(panel, go);
  else leave = (mode === "b2b" ? showForm : showPeopleForm)(panel, config, go);
}
document.getElementById("mode").addEventListener("click", (e) => {
  const mode = e.target.closest("a")?.dataset.mode;
  if (!mode || mode === "firma" || mode === user.mode) return;
  user.mode = mode; // where they land the next time
  api("/api/me", "PATCH", { mode }).catch(() => {});
});

// Somebody logged in or out in another tab: both tabs are the same person again after this.
const WHO = "search.who";
window.addEventListener("storage", (e) => e.key === WHO && location.reload());

document.getElementById("lang").addEventListener("click", () => {
  setLang(lang === "en" ? "ro" : "en");
  labels();
  if (config) route();
  if (user) api("/api/me", "PATCH", { lang }).catch(() => {});
  else {
    chosen = true;
    dispatchEvent(new Event("language"));
  }
});
document.getElementById("logout").addEventListener("click", async () => {
  try {
    leave?.(); // saves a note that is still being written
    leave = null;
    await sendDrafts();
    await api("/api/logout", "POST", {});
  } catch (e) {
    return toast(e.message);
  }
  localStorage.setItem(WHO, "");
  location.replace(location.pathname);
});

await loadTexts();
try {
  const me = await api("/api/me");
  ({ user, brand } = me);
  const mapReady = map.init();
  if (!user) {
    document.body.dataset.page = "login";
    const login = showLogin(panel, side, mapReady, me);
    labels();
    mapReady.then(() => user || map.label());
    user = await login;
    document.body.classList.add("entering");
    localStorage.setItem(WHO, `${user.name} ${Date.now()}`);
    if (chosen) api("/api/me", "PATCH", { lang }).catch(() => {});
    else setLang(user.lang);
  } else setLang(user.lang);
  remember(user);
  if (user.goHome) history.replaceState(null, "", location.pathname); // what was chosen on the login page counts, not the address
  config = await api("/api/config");
  learnKinds(config.industries);
  await mapReady;
  document.getElementById("who").textContent = user.name;
  labels();
  document.body.dataset.page = "app";
  map.loadCounties(config.countries);
  window.addEventListener("hashchange", route);
  route();
} catch (e) {
  toast(e.message);
}
