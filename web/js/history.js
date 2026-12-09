import { api, h, toast, when } from "./util.js";
import { areaName, t, typeName } from "./i18n.js";
import { draft } from "./form.js";

const title = ({ params: p }) => `${p.what.map(typeName).join(", ")}: ${p.areas.map(areaName).join(", ")}`;

export function showHistory(panel, go) {
  let alive = true, timer;
  const list = h("ul");
  const seen = h("aside.viewed", { hidden: true });
  panel.replaceChildren(h("div.history", h("div", h("h1", t("nav_list")), list), seen));


  async function remove(s) {
    if (!confirm(t("delete_sure", { title: title(s), n: s.leads }))) return;
    try {
      await api(`/api/searches/${s.id}`, "DELETE");
    } catch (e) {
      toast(e.message);
    }
    load();
  }
  async function load() {
    clearTimeout(timer);
    let all, viewed;
    try {
      [all, viewed] = await Promise.all([api("/api/searches"), api("/api/viewed")]);
    } catch (e) {
      if (alive) toast(e.message);
      return;
    }
    if (!alive) return;
    seen.hidden = !viewed.length;
    seen.replaceChildren(h("h2", t("viewed_title")), h("ul", viewed.map((l) => h("li", h("a", { href: `#/search/${l.search_id}/${l.id}` },
      h("b", l.name), h("small", [when(l.viewed), l.status !== "new" && t(`status_${l.status}`)].filter(Boolean).join(", ")))))));
    if (!all.length) {
      list.replaceChildren(h("p", t("list_empty"), " ", h("a", { href: "#/" }, t("list_first")), "."));
      return;
    }
    list.replaceChildren(...all.map((s) => {
      const facts = [when(s.created), t("companies", { n: s.leads }), s.liked && t("n_liked", { n: s.liked }), s.contacted && t("n_contacted", { n: s.contacted }),
        s.status !== "done" && t(`state_${s.status}`)];
      return h("li",
        h("a", { href: `#/search/${s.id}` }, h("b", title(s)), h("small", facts.filter(Boolean).join(", "))),
        h("div.acts",
          h("button.plain", { onclick: () => { draft(s.params); go("#/"); } }, t("again")),
          h("button.plain.danger", { onclick: () => remove(s) }, t("delete"))));
    }));
    if (all.some((s) => s.status === "running" || s.status === "queued")) timer = setTimeout(load, 3000);
  }
  load();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}
