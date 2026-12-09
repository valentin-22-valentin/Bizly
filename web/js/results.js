import { api, h, plain, showQuota, toast, webUrl } from "./util.js";
import { areaName, decimal, lang, problem, t, typeName, typeWords } from "./i18n.js";
import { draft } from "./form.js";
import { closeMap, mapIsOpen, onMapClosed, openMap } from "./small.js";
import * as map from "./map.js";

const SOCIAL = { facebook: "Facebook", instagram: "Instagram", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube" };
const shortUrl = (u) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");
const SORTS = {
  best: (a, b) => b.hits - a.hits || !!b.emails.length - !!a.emails.length || !!b.phone - !!a.phone || b.reviews - a.reviews,
  size: (a, b) => b.reviews - a.reviews,
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.reviews - a.reviews,
  name: (a, b) => a.name.localeCompare(b.name, lang),
};

// Words too common to say anything about what a company does.
const COMMON = new Set(["company", "companie", "firma", "service", "services", "servicii", "pentru", "birou", "cabinet", "agentie", "agency", "centru", "center", "salon", "magazin", "store", "shop"]);

/** Splits text into pieces, marking the words that were searched for: [["We make ", false], ["steel", true], ...] */
function findWords(text, what) {
  const stems = what.flatMap(typeWords).flatMap((w) => plain(w).split(/[^a-z0-9]+/))
    .filter((w) => w.length >= 4 && !COMMON.has(w)).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  return text.split(/([^\p{L}\p{N}]+)/u).filter(Boolean).map((piece) => [piece, stems.some((s) => plain(piece).startsWith(s))]);
}

/** Shows one search and keeps it fresh; opens the company called first, if any. Returns a function that ends the refreshing. */
export function showResults(panel, detail, config, id, first, go) {
  let alive = true, timer, search = null, tab = "all", sort = "best", open = null, drawn = "";
  const leads = new Map(), rows = new Map();
  const head = h("div.head"), tools = h("div.tools", { hidden: true }), list = h("div.entries");
  panel.replaceChildren(head, tools, list);

  async function load() {
    clearTimeout(timer);
    let data;
    try {
      data = await api(`/api/searches/${id}?after=${Math.max(0, ...leads.keys())}`);
    } catch (e) {
      if (!alive) return;
      if (e.status === 404) return go("#/searches");
      toast(e.message);
      timer = setTimeout(load, 4000);
      return;
    }
    if (!alive) return;
    const fresh = !search;
    if (fresh) map.showResults(data.params.areas, pick);
    search = data;
    showQuota(data.quota);
    config.quota = data.quota;
    for (const l of data.leads) {
      if (!l.phone_intl.startsWith("+40")) l.phone = l.phone_intl; // callable from Romania as it is
      l.words = findWords(l.about || "", search.params.what);
      l.hits = Math.min(2, l.words.filter(([, hit]) => hit).length);
      leads.set(l.id, l);
      map.putPin(l, !fresh);
    }
    map.scan(search.status === "running" ? search.stats.rect : null);
    drawHead();
    drawList();
    if (fresh && leads.has(first)) pick(first);
    if (busy()) timer = setTimeout(load, 1500);
  }
  const busy = () => search.status === "queued" || search.status === "running";
  const change = () => {
    draft(search.params);
    go("#/");
  };

  // ---- top of the page
  function drawHead() {
    const { params: p, stats, status } = search, n = leads.size;
    const stamp = JSON.stringify([status, stats, [...leads.values()].map((l) => l.status === "dropped")]);
    if (stamp === drawn) return;
    drawn = stamp;
    const wasOpen = head.querySelector("details")?.open;
    const focused = head.contains(document.activeElement) ? document.activeElement.textContent : null;
    const stop = async (e) => {
      e.target.disabled = true;
      try {
        await api(`/api/searches/${id}/stop`, "POST", {});
      } catch (err) {
        toast(err.message);
      }
      load();
    };
    const keep = [...leads.values()].filter((l) => l.status !== "dropped").length;
    const acts = h("div.acts",
      keep > 0 && h("a.btn.excel", { href: `/api/searches/${id}/export.xlsx?lang=${lang}` }, t("excel", { n: keep })),
      keep > 0 && h("a.btn", { href: `/api/searches/${id}/export.csv?lang=${lang}` }, "CSV"),
      busy() ? h("button.btn", { onclick: stop }, t("stop")) : h("button.btn", { onclick: change }, t("change")));
    head.replaceChildren(
      h("div.top",
        h("div.title", h("h1", p.what.map(typeName).join(", ")), h("p.sub", p.areas.map((a) => (a.region ? areaName(a) : t("area", { name: areaName(a), km: Math.round(a.radius) }))).join("; "))),
        acts),
      busy() ? progress(n) : ended(n, wasOpen));
    if (focused) [...head.querySelectorAll("button, a, summary")].find((el) => el.textContent === focused)?.focus();
  }
  function progress(n) {
    const { stats, params, status } = search;
    if (status === "queued") return h("p.ended", t("queued"));
    const bar = h("i");
    bar.style.width = `${Math.min(100, (n / params.target) * 100)}%`;
    const now = stats.now?.[0];
    return h("div.run", h("div.meter", bar),
      h("p", h("span", t("progress", { found: n, target: params.target, checked: stats.checked || 0 })), now && h("span.now", now)));
  }
  function ended(n, wasOpen) {
    const { stats, status, message } = search;
    const bad = status === "error";
    const how = status === "stopped" ? (message === "interrupted" ? "interrupted" : "stopped") : message;
    const text = bad ? problem(message) : t(`end_${how}`, { n });
    const skipped = Object.entries(stats.skipped || {}).filter(([k]) => k !== "outside").sort((a, b) => b[1] - a[1]);
    const total = skipped.reduce((sum, [, c]) => sum + c, 0);
    const cls = bad ? "ended.bad" : "ended";
    if (!total) return h(`p.${cls}`, text);
    return h(`details.${cls}`, { open: wasOpen }, h("summary", `${text} ${t("left_out", { n: total })}`),
      h("ul", skipped.map(([k, c]) => h("li", t(`skip_${k}`, { n: c })))));
  }

  // ---- the list
  function drawList() {
    const all = [...leads.values()];
    const num = (st) => all.filter((l) => l.status === st).length;
    const tabs = [["all", all.length - num("dropped")], ...config.statuses.map((k) => [k, num(k)])];
    if (tools.contains(document.activeElement) && document.activeElement.tagName === "SELECT") {
      // leave an open drop-down alone
    } else {
      const focus = tools.contains(document.activeElement) ? document.activeElement.dataset.tab : null;
      tools.replaceChildren(
        h("div.tabs", tabs.map(([k, c]) => h("button", { "data-tab": k, "aria-pressed": String(tab === k), onclick: () => { tab = k; drawList(); } }, `${t(`tab_${k}`)} `, h("span", c)))),
        sortSelect());
      if (focus) tools.querySelector(`[data-tab="${focus}"]`)?.focus();
    }
    tools.hidden = !all.length;

    const shown = all.filter((l) => (tab === "all" ? l.status !== "dropped" || l.id === open : l.status === tab)).sort(SORTS[sort]);
    map.showOnly(new Set(shown.map((l) => l.id)));
    if (!shown.length) return list.replaceChildren(empty(all.length));
    const focus = list.contains(document.activeElement) ? document.activeElement : null;
    const want = shown.map((l) => {
      if (!rows.has(l.id)) rows.set(l.id, row(l));
      return rows.get(l.id);
    });
    if (want.length !== list.children.length || want.some((r, i) => r !== list.children[i])) {
      list.replaceChildren(...want);
      focus?.focus({ preventScroll: true });
    }
  }
  function sortSelect() {
    const el = h("select.mini", { "aria-label": t("sort_label"), onchange: () => { sort = el.value; drawList(); } },
      Object.keys(SORTS).map((k) => h("option", { value: k }, t(`sort_${k}`))));
    el.value = sort;
    return h("div.sort", el);
  }
  function empty(any) {
    if (any) return h("div.nothing", h("p.hint", t("empty_tab")));
    if (busy()) return h("div.nothing", h("p", t("empty_busy")));
    if (search.status === "error") return "";
    return h("div.nothing", h("h2", t("empty_title")),
      h("p", t("empty_text")),
      h("button.btn.strong", { onclick: change }, t("change")));
  }
  const marked = (l) => l.words.map(([text, hit]) => (hit ? h("mark", text) : text));
  function row(l) {
    const meta = [l.type, l.rating ? `${decimal(l.rating)} (${t("reviews", { n: l.reviews })})` : "", l.address].filter(Boolean).join(", ");
    const el = h("button.entry", { onclick: () => pick(l.id), "aria-current": String(open === l.id), onmouseenter: () => map.hoverPin(l.id), onmouseleave: () => map.hoverPin(null) },
      h("div.line", h("span.name", l.name), l.status !== "new" && h(`span.st.${l.status}`, t(`status_${l.status}`)),
        h("span.dots"), l.phone ? h("span.tel", l.phone) : h("span.tel.none", t("no_phone"))),
      h("div.line2", h("span", meta), l.emails[0] && h("span.mail", l.emails[0])),
      l.about && h("p.about", marked(l)));
    el.classList.toggle("dropped", l.status === "dropped");
    el.classList.toggle("seen", l.viewed);
    el.addEventListener("keydown", (e) => {
      const next = e.key === "ArrowDown" ? el.nextElementSibling : e.key === "ArrowUp" ? el.previousElementSibling : null;
      if (!next) return;
      e.preventDefault();
      next.focus();
      next.click();
    });
    return el;
  }
  function redrawRow(l) {
    rows.set(l.id, row(l));
    drawList();
  }

  // ---- one company
  let fromList = false; // on a phone: where closing the card leads back to
  function pick(lid) {
    flush();
    if (open === null) fromList = !mapIsOpen();
    openMap();
    rows.get(open)?.setAttribute("aria-current", "false");
    open = lid;
    rows.get(lid)?.setAttribute("aria-current", "true");
    rows.get(lid)?.scrollIntoView({ block: "nearest" });
    detail.replaceChildren(card(leads.get(lid)));
    detail.hidden = false;
    detail.scrollTop = 0;
    map.pickPin(lid);
    clearTimeout(look);
    look = setTimeout(looked, 1000, leads.get(lid)); // not those only passed by on the way down the list
  }
  let look;
  function looked(l) {
    l.viewed = true;
    rows.get(l.id)?.classList.add("seen");
    api(`/api/leads/${l.id}/view`, "POST", {}).catch(() => {});
  }
  const closeCard = () => (mapIsOpen() && fromList ? closeMap() : putCardAway());
  function putCardAway() {
    if (open === null) return;
    flush();
    clearTimeout(look);
    const r = rows.get(open);
    r?.setAttribute("aria-current", "false");
    open = null;
    detail.hidden = true;
    map.pickPin(null);
    map.fit(search.params.areas, 1600);
    drawList();
    r?.focus({ preventScroll: true });
  }

  let pending = null; // a note not saved yet
  function flush() {
    if (!pending) return;
    const { lead, text, out, wait } = pending;
    clearTimeout(wait);
    pending = null;
    lead.note = text;
    api(`/api/leads/${lead.id}`, "PATCH", { note: text })
      .then(() => (out.textContent = t("saved")))
      .catch((e) => toast(`${t("note_failed")} ${e.message}`));
  }
  async function setStatus(l, st) {
    const old = l.status;
    const apply = (value) => {
      l.status = value;
      map.putPin(l);
      redrawRow(l);
      drawHead();
    };
    apply(st);
    try {
      await api(`/api/leads/${l.id}`, "PATCH", { status: st });
    } catch (e) {
      apply(old);
      if (open === l.id) detail.replaceChildren(card(l));
      toast(e.message);
    }
  }

  function card(l) {
    const copy = (text) => h("button.plain", {
      onclick: async (e) => {
        const b = e.currentTarget;
        try {
          await navigator.clipboard.writeText(text);
          b.textContent = t("copied");
        } catch {
          b.textContent = t("copy_failed");
        }
        setTimeout(() => (b.textContent = t("copy")), 1600);
      },
    }, t("copy"));
    const link = (href, text) => (webUrl(href) ? h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text) : h("em", text));
    const line = (label, ...rest) => h("li", h("span", label), ...rest);
    const noMail = !l.website || l.social_only ? t("mail_no_site") : l.site_seen ? t("mail_not_found") : t("mail_no_open");
    const reach = h("ul.reach",
      l.emails.length ? l.emails.map((m, i) => line(i ? "" : t("email"), h("a", { href: `mailto:${m}` }, m), copy(m))) : line(t("email"), h("em", noMail)),
      l.phone ? line(t("phone"), h("a", { href: `tel:${l.phone_intl.replace(/[^+\d]/g, "")}` }, l.phone), copy(l.phone_intl)) : line(t("phone"), h("em", t("none"))),
      line(t("website"), l.website ? link(l.website, shortUrl(l.website)) : h("em", t("none"))),
      Object.entries(l.social).map(([k, url]) => line(SOCIAL[k], link(url, shortUrl(url)))),
      line(t("address"), link(l.maps, l.address || t("open_map"))));

    const out = h("p.saved", { role: "status" });
    const note = h("textarea", {
      id: "note", value: l.note, placeholder: t("note_example"),
      oninput: () => {
        clearTimeout(pending?.wait);
        out.textContent = "";
        pending = { lead: l, text: note.value, out, wait: setTimeout(flush, 700) };
      },
      onblur: flush,
    });
    const status = h("div.pick", { role: "radiogroup", "aria-label": t("status_label") }, config.statuses.map((k) =>
      h("label", h("input", { type: "radio", name: "status", value: k, checked: l.status === k, onchange: () => setStatus(l, k) }), h("span", t(`status_${k}`)))));
    return h("article.card",
      h("header",
        h("div", h("h2", l.name), h("p.meta", [l.type, l.rating ? t("on_google", { rating: decimal(l.rating), reviews: t("reviews", { n: l.reviews }) }) : t("not_rated")].filter(Boolean).join(", "))),
        h("button.x", { "aria-label": t("close"), onclick: closeCard })),
      status, l.about && h("p.about.full", marked(l)), reach,
      h("h3", h("label", { htmlFor: "note" }, t("note"))), note, out);
  }

  const onKey = (e) => {
    if (e.key === "Escape" && !detail.hidden && e.target.tagName !== "TEXTAREA") closeCard();
  };
  document.addEventListener("keydown", onKey);
  const stopListening = onMapClosed(putCardAway);
  load();
  return () => {
    stopListening();
    flush();
    alive = false;
    clearTimeout(timer);
    clearTimeout(look);
    document.removeEventListener("keydown", onKey);
    map.scan(null);
  };
}
