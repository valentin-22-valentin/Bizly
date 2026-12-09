import { api, h } from "./util.js";
import { lang, t } from "./i18n.js";
import * as map from "./map.js";

// The thumb index along the edge of the page: every letter has a town.
const TOWNS = {
  A: ["Arad", 21.3187, 46.1753], B: ["Brașov", 25.589, 45.642], C: ["Cluj-Napoca", 23.5899, 46.7694], D: ["Deva", 22.9, 45.878],
  E: ["Eger", 20.3755, 47.9005], F: ["Făgăraș", 24.973, 45.8445], G: ["Galați", 28.0535, 45.434], H: ["Hunedoara", 22.902, 45.7535],
  I: ["Iași", 27.587, 47.16], J: ["Jimbolia", 20.7195, 45.792], K: ["Kraków", 19.9373, 50.0617], L: ["Lugoj", 21.902, 45.6885],
  M: ["Mediaș", 24.3505, 46.1645], N: ["Năsăud", 24.4065, 47.2835], O: ["Oradea", 21.9285, 47.0555], P: ["Pitești", 24.869, 44.8565],
  Q: ["Quedlinburg", 11.142, 51.789], R: ["Reghin", 24.708, 46.776], S: ["Sibiu", 24.1515, 45.7975], T: ["Timișoara", 21.2285, 45.7565],
  U: ["Ulm", 9.9915, 48.3985], V: ["Vienna", 16.3731, 48.2085], W: ["Warsaw", 21.0122, 52.2497], X: ["Xanten", 6.453, 51.662],
  Y: ["York", -1.0815, 53.9605], Z: ["Zalău", 23.057, 47.191],
};
const LETTERS = Object.keys(TOWNS);

/** Shows the page where people log in. The promise gives the user once they are in. */
export function showLogin(panel, side, mapReady, { industries, invite }) {
  let joining = false, name = "", password = "", mode = null, industry = "", code = "", letter = "C", timer, over = false;

  // ---- the index
  const plate = h("p.town");
  const tabs = LETTERS.map((l) => h("button", { type: "button", tabIndex: -1, onclick: () => turnTo(l) }, l));
  const index = h("div.index", { "aria-hidden": "true" }, tabs);
  function turnTo(l) {
    if (l === letter) return;
    letter = l;
    mark();
    go();
  }
  const mark = () => tabs.forEach((b, i) => b.classList.toggle("on", LETTERS[i] === letter));
  function go() {
    const [town, ...at] = TOWNS[letter];
    plate.replaceChildren(h("span", town));
    map.showTown(at);
  }
  mark();
  side.append(index, plate);
  mapReady.then(() => over || go());

  // ---- the page
  const page = h("div.login");
  panel.replaceChildren(page);
  return new Promise((done) => {
    function draw(focus) {
      const error = h("p.oops", { role: "alert", hidden: true });
      const user = h("input", {
        type: "text", id: "username", name: "username", value: name, maxLength: 30, required: true, spellcheck: false, autocapitalize: "none", autocomplete: "username",
        oninput: () => {
          name = user.value;
          const first = name.trim().normalize("NFD")[0]?.toUpperCase();
          clearTimeout(timer);
          if (TOWNS[first]) timer = setTimeout(turnTo, 350, first);
        },
      });
      const pass = h("input", {
        type: "password", id: "password", name: "password", value: password, maxLength: 200, required: true, autocomplete: joining ? "new-password" : "current-password",
        oninput: () => (password = pass.value),
      });
      const show = h("button.show", {
        type: "button", "aria-pressed": "false",
        onclick: () => {
          const open = pass.type === "password";
          pass.type = open ? "text" : "password";
          show.textContent = t(open ? "login_hide" : "login_show");
          show.setAttribute("aria-pressed", String(open));
          pass.focus();
        },
      }, t("login_show"));
      const button = h("button.go", { type: "submit" }, t(joining ? "join_go" : "login_go"));
      const sells = h("div.sells", { role: "radiogroup", "aria-labelledby": "sells" }, ["b2b", "b2c"].map((k) =>
        h("label", h("input", { type: "radio", name: "mode", value: k, checked: mode === k, onchange: () => { mode = k; error.hidden = true; } }),
          h("span", t(`mode_${k}`), h("small", k.toUpperCase())))));
      const trade = h("select", { id: "industry", onchange: () => (industry = trade.value) },
        h("option", { value: "" }, t("industry_none")), industries.map((i) => h("option", { value: i.id }, i[lang])));
      trade.value = industry;
      const ticket = h("input", { type: "text", id: "invite", value: code, maxLength: 20, autocomplete: "off", autocapitalize: "characters", oninput: () => (code = ticket.value) });
      const rule = h("p", t("join_rule"));
      const form = h("form", {
        noValidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          name = user.value;
          password = pass.value;
          if (joining && !mode) {
            error.textContent = t("err_need_mode");
            error.hidden = false;
            return sells.querySelector("input").focus();
          }
          button.disabled = true;
          error.hidden = true;
          try {
            const { user: me } = await api(joining ? "/api/register" : "/api/login", "POST", { username: name, password, lang, mode, industry, invite: code });
            over = true;
            clearTimeout(timer);
            index.remove();
            plate.remove();
            map.leaveTown();
            removeEventListener("language", relabel);
            done({ ...me, goHome: joining || Boolean(mode) });
          } catch (err) {
            error.textContent = err.message;
            error.hidden = false;
            rule.hidden = err.code === "password_short"; // it says the same
            button.disabled = false;
            (/^username/.test(err.code) ? user : err.code === "invite_bad" ? ticket : pass).select();
          }
        },
      },
        h("div.entryline", h("label", { htmlFor: "username" }, t("login_username")), user),
        h("div.entryline", h("label", { htmlFor: "password" }, t("login_password")), pass, show),
        h("div.entryline", h("span.label", { id: "sells" }, t("login_sells")), sells),
        joining && h("div.entryline", h("label", { htmlFor: "industry" }, t("login_industry")), trade),
        joining && invite && h("div.entryline", h("label", { htmlFor: "invite" }, t("login_invite")), ticket),
        h("div.foot", button, joining && rule),
        error);
      const word = (key, mine) => (mine === joining
        ? h("h1", t(key))
        : h("button.other", { type: "button", onclick: () => { joining = !joining; draw("username"); } }, t(key)));
      page.replaceChildren(h("div.words", word("login_word", false), word("join_word", true)), form, h("p.what", t("login_about")));
      if (focus) page.querySelector(`#${focus}`).focus();
    }
    const relabel = () => draw(document.activeElement?.id === "password" ? "password" : null);
    addEventListener("language", relabel);
    draw("username");
  });
}
