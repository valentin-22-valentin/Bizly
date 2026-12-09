// B2C: the three people most likely to buy what somebody sells.
import { api, h, toast, when } from "./util.js";
import { areaName, lang, t } from "./i18n.js";
import { keep, left } from "./drafts.js";
import { anybody, face } from "./face.js";
import { placePicker } from "./places.js";
import { mapSays } from "./small.js";
import * as map from "./map.js";

// ---- the form

const START = { what: "", price: "mid", buyers: "", tried: "", budget: "small", areas: [] };
const draft = (params) => keep("people", params);

export function showPeopleForm(panel, config, go, problem = "") {
  const s = structuredClone(Object.fromEntries(Object.entries(START).map(([k, v]) => [k, left("people")[k] ?? v])));
  const params = () => ({ ...s, lang, areas: s.areas.map(({ redraw, ...a }) => a) });
  const save = () => draft(params());
  const places = placePicker(s, config, save);

  const whatErr = h("p.err", { hidden: true, role: "alert" });
  const what = h("textarea", {
    id: "sell", rows: 3, maxLength: 400, value: s.what, placeholder: t("sell_example"),
    oninput: () => { s.what = what.value; whatErr.hidden = true; save(); },
  });
  const buyers = h("textarea", {
    id: "buyers", rows: 2, maxLength: 400, value: s.buyers, placeholder: t("buyers_example"),
    oninput: () => { s.buyers = buyers.value; save(); },
  });
  const tried = h("textarea", {
    id: "tried", rows: 2, maxLength: 400, value: s.tried, placeholder: t("tried_example"),
    oninput: () => { s.tried = tried.value; save(); },
  });
  const pick = (name, options) => h("div.pick", options.map((k) => h("label",
    h("input", { type: "radio", name, value: k, checked: s[name] === k, onchange: () => { s[name] = k; save(); } }), h("span", t(`${name}_${k}`)))));

  let busy;
  async function submit(e) {
    e.preventDefault();
    const sells = s.what.trim().length >= 3;
    whatErr.textContent = t("err_need_sell");
    whatErr.hidden = sells;
    const placed = places.given(sells);
    if (!sells) return what.focus();
    if (!placed) return;
    busy = thinking("people_busy");
    panel.replaceChildren(busy);
    panel.scrollTop = 0;
    try {
      const { id } = await api("/api/people", "POST", params());
      if (busy.isConnected) go(`#/people/${id}`);
    } catch (err) {
      busy.stop();
      if (busy.isConnected) showPeopleForm(panel, config, go, err.message);
    }
  }
  panel.replaceChildren(h("form.search", { noValidate: true, onsubmit: submit },
    h("div.fields",
      h("div", h("h1", t("people_title")), h("p.lead", t("people_lead"), " ", h("a", { href: "#/people/example" }, t("people_example")))),
      problem && h("p.ended.bad", { role: "alert" }, problem),
      h("div", h("label.q", { htmlFor: "sell" }, t("sell_q")), what, whatErr),
      places.node,
      h("fieldset", h("legend.q", t("price_q")), pick("price", ["low", "mid", "high"])),
      h("div", h("label.q", { htmlFor: "buyers" }, t("buyers_q")), buyers),
      h("div", h("label.q", { htmlFor: "tried" }, t("tried_q")), tried),
      h("fieldset", h("legend.q", t("budget_q")), pick("budget", ["none", "small", "more"]))),
    h("div.launch", h("button.go", { type: "submit" }, t("people_go")))));
  places.draw();
  return () => busy?.stop();
}

/** Faces that keep changing, while the AI thinks. */
function thinking(text) {
  const faces = h("div.lineup");
  const shuffle = () => faces.replaceChildren(...[0, 1, 2].map(() => face(anybody())));
  shuffle();
  const shuffling = setInterval(shuffle, matchMedia("(prefers-reduced-motion: reduce)").matches ? 2000 : 320);
  const node = h("div.thinking", { role: "status" }, faces, h("h1", t(text)), h("p", t("people_busy_more")));
  node.stop = () => clearInterval(shuffling);
  return node;
}

function copier(text) {
  const button = h("button.plain", {
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = t("copied");
      } catch {
        button.textContent = t("copy_failed");
      }
      setTimeout(() => (button.textContent = t("copy")), 1600);
    },
  }, t("copy"));
  return button;
}
const bullets = (items) => h("ul", items.map((x) => h("li", x)));

// ---- how many people like that live where (Eurostat)

let population = null; // region -> [year, women in 18 five-year groups, men]
async function loadPopulation() {
  population ??= await fetch("/population.json").then((r) => r.json()).catch(() => ({}));
}
function count(region, { sex, age_from: from, age_to: to }) {
  const [, women, men] = population[region];
  const sum = (groups) => groups.reduce((total, n, i) => {
    const low = i * 5, high = i === 17 ? 100 : low + 5;
    return total + n * Math.max(0, (Math.min(to + 1, high) - Math.max(from, low)) / (high - low));
  }, 0);
  return (sex === "M" ? 0 : sum(women)) + (sex === "F" ? 0 : sum(men));
}
const number = (n) => (Math.round(n / 100) * 100).toLocaleString(lang === "ro" ? "ro" : "en-GB");
const crowd = (a) => t(`crowd_${a.sex}`, { from: a.age_from, to: a.age_to });

// ---- the three customers

/** id: a number, or "example" for the one that comes with the program. */
export function showProfile(panel, config, id, go) {
  let alive = true, profile, chosen = 0, busy;
  panel.replaceChildren();
  (async () => {
    try {
      const get = id === "example" ? fetch(`/example/people.${lang}.json`).then((r) => r.json()) : api(`/api/people/${id}`);
      [profile] = await Promise.all([get, loadPopulation(), map.countiesLoaded]);
    } catch (e) {
      if (!alive) return;
      if (e.status === 404) return go("#/profiles");
      return toast(e.message);
    }
    if (alive) draw();
  })();

  function draw() {
    const { params: p, avatars } = profile;
    const card = h("article.customer"), people = h("div"), tips = h("div.advising", { hidden: true });
    const tabs = avatars.map((a, i) => h("button", { type: "button", onclick: () => choose(i) }, face(a), h("b", a.name), h("span", t("years", { n: a.age }))));
    const choose = (i) => {
      chosen = i;
      tabs.forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
      card.replaceChildren(...customer(avatars[i]));
      showOnMap(avatars[i]);
    };
    const again = () => {
      draft(p);
      go("#/people");
    };
    const pages = [[people, "tab_people"], [tips, "tab_advice"]];
    const turn = (page) => {
      pages.forEach(([p], i) => {
        p.hidden = p !== page;
        buttons[i].setAttribute("aria-pressed", String(p === page));
      });
      if (page === tips && !tips.firstChild) advise(tips);
    };
    const buttons = pages.map(([page, text]) => h("button", { type: "button", onclick: () => { turn(page); panel.scrollTop = 0; } }, t(text)));
    people.append(
      h("div.lineup", { role: "group", "aria-label": t("people_three") }, tabs), card,
      h("div.next", h("p", t("advice_next")), h("button.go", { onclick: () => buttons[1].click() }, t("advice_go"))),
      h("p.byai", t("people_ai")));
    panel.replaceChildren(
      h("div.head",
        h("div.top",
          h("div.title", h("h1", p.what), h("p.sub", p.areas.map(areaName).join(", "))),
          h("div.acts", h("button.btn", { onclick: again }, t("people_again"))))),
      h("div.tools", h("div.tabs", buttons)), people, tips);
    turn(people);
    choose(chosen);
  }

  /** Marketing advice: what was saved, or new one. */
  async function advise(page, fresh = false) {
    if (!profile.advice || fresh) {
      busy = thinking("advice_busy");
      page.replaceChildren(busy);
      panel.scrollTop = 0;
      try {
        const crowds = profile.avatars.map((a) => Math.round(home().reduce((n, r) => n + count(r, a), 0)));
        profile.advice = await api(`/api/people/${id}/advice`, "POST", { lang, crowds });
      } catch (e) {
        if (alive) page.replaceChildren(h("div.thinking", h("p.ended.bad", { role: "alert" }, e.message), h("button.go", { onclick: () => advise(page, fresh) }, t("advice_retry"))));
        return;
      } finally {
        busy.stop();
      }
    }
    if (alive) page.replaceChildren(advice(profile.advice, () => advise(page, true)), h("p.byai", t("advice_ai")));
  }

  function advice(d, again) {
    const tip = (x) => h("li",
      h("h4", x.title),
      h("p.meta", [t(`cost_${x.cost}`), t(`time_${x.time}`), x.who && t("advice_for", { name: profile.avatars[x.who - 1].name })].filter(Boolean).join(", ")),
      h("p", x.why), bullets(x.steps),
      x.text && h("div.ready", h("p", x.text), copier(x.text)));
    return h("article.customer.advice",
      h("header", h("h2", t("advice_title"))),
      h("p.portrait", d.verdict),
      h("div.two", h("section", h("h3", t("advice_helps")), bullets(d.helps)), h("section", h("h3", t("advice_hurts")), bullets(d.hurts))),
      h("section", h("h3", t("advice_pitch"), copier(d.pitch)), h("blockquote", h("strong", d.pitch))),
      h("section", h("h3", t("advice_tips")), h("ol.tips", d.tips.map(tip))),
      h("section.avoid", h("h3", t("advice_avoid")), bullets(d.avoid)),
      id !== "example" && h("button.btn", { onclick: again }, t("advice_again")));
  }

  /** The counties that were chosen; a circle counts as the county it lies in. */
  const home = () => [...new Set(profile.params.areas.flatMap((a) => {
    if (a.region?.startsWith("C-")) return map.countiesOf(a.country);
    return a.region ?? map.countyAt(a);
  }))].filter((r) => population[r]);

  function showOnMap(a) {
    const countries = [...new Set(profile.params.areas.map((x) => x.country))];
    const counts = new Map(countries.flatMap(map.countiesOf).filter((r) => population[r]).map((r) => [r, count(r, a)]));
    map.showPeople(profile.params.areas, counts, crowd(a), number);
    mapSays(crowd(a));
  }

  function customer(a) {
    const regions = home(), total = regions.reduce((n, r) => n + count(r, a), 0);
    const areas = profile.params.areas;
    const where = areas.length > 1 ? t("crowd_here") : t("crowd_in", { place: areas.map(areaName).join(", ") });
    const boxes = a.places.map((p) => h("input", { type: "checkbox", value: p.search, checked: true, onchange: () => (find.disabled = !boxes.some((b) => b.checked)) }));
    const find = h("button.go", {
      onclick: () => { // over to B2B, with the form filled in
        keep("form", { ...left("form"), what: boxes.filter((b) => b.checked).map((b) => b.value), areas, target: 25 });
        go("#/");
      },
    }, t("places_go"));
    return [
      h("header", h("h2", `${a.name}, ${a.age}`), h("p.meta", a.job)),
      h("p.portrait", a.about),
      total > 0 && h("p.crowd", h("strong", number(total)), h("span", `${crowd(a)} ${where} `, h("small", `(Eurostat ${population[regions[0]][0]})`))),
      h("div.two", h("section", h("h3", t("wants")), bullets(a.wants)), h("section", h("h3", t("doubts")), bullets(a.doubts))),
      h("section", h("h3", t("channels")), h("ul.dotted", a.channels.map((c) => h("li", h("b", c.where), h("i"), h("span", c.when))))),
      h("section", h("h3", t("advert"), copier(`${a.ad.headline}\n${a.ad.text}`)), h("blockquote", h("strong", a.ad.headline), h("p", a.ad.text))),
      h("section", h("h3", t("places_q")), h("p.hint", t("places_hint")), h("div.pick", a.places.map((p, i) => h("label", boxes[i], h("span", p.label)))), find),
    ].filter(Boolean);
  }
  return () => {
    alive = false;
    busy?.stop();
  };
}

// ---- earlier ones

export function showProfiles(panel, go) {
  let alive = true;
  const list = h("ul");
  panel.replaceChildren(h("div.history", h("div", h("h1", t("nav_profiles")), list)));
  async function load() {
    let all;
    try {
      all = await api("/api/people");
    } catch (e) {
      if (alive) toast(e.message);
      return;
    }
    if (!alive) return;
    if (!all.length) return list.replaceChildren(h("p", t("profiles_empty"), " ", h("a", { href: "#/people" }, t("profiles_first")), "."));
    list.replaceChildren(...all.map((x) => h("li",
      h("a", { href: `#/people/${x.id}` }, h("b", x.params.what), h("small", [when(x.created), x.params.areas.map(areaName).join(", "), x.customers].join(", "))),
      h("div.acts",
        h("button.plain", { onclick: () => { draft(x.params); go("#/people"); } }, t("again")),
        h("button.plain.danger", { onclick: () => remove(x) }, t("delete"))))));
  }
  async function remove(x) {
    if (!confirm(t("profile_delete_sure", { title: x.params.what }))) return;
    try {
      await api(`/api/people/${x.id}`, "DELETE");
    } catch (e) {
      toast(e.message);
    }
    load();
  }
  load();
  return () => {
    alive = false;
  };
}
