import { api, h, plain, toast } from "./util.js";
import { lang, t, typeName } from "./i18n.js";
import { combo } from "./combo.js";
import { keep, left } from "./drafts.js";
import { placePicker } from "./places.js";

const MOST_KINDS = 10;
const START = {
  what: [], areas: [], need_email: false, need_phone: false, need_site: false,
  only_new: true, size: "any", rating: "any", exclude: [], target: 50,
};

/** Fills the form in, for the next time it is shown. */
export const draft = (params) => keep("form", params);

function load() {
  const saved = left("form");
  return structuredClone(Object.fromEntries(Object.entries(START).map(([k, v]) => [k, saved[k] ?? v])));
}

export function showForm(panel, config, go) {
  const s = load();
  const params = () => ({ ...s, lang, areas: s.areas.map(({ redraw, ...a }) => a) });
  const save = () => draft(params());

  // ---- which companies: type anything ...
  const whatErr = h("p.err", { hidden: true, role: "alert" });
  const whatInput = h("input", { type: "text", id: "what" });
  const kinds = config.industries.flatMap((i) => i.kinds.map((k) => ({
    label: k[lang], value: k.en, own: plain(k[lang]), keys: [k.en, k.ro, k.hu].map(plain), industry: plain(i[lang]),
  })));
  function addWhat(text) {
    const typed = plain(text.trim());
    const value = kinds.find((k) => k.keys.includes(typed))?.value ?? text.trim();
    if (value && !s.what.some((w) => plain(w) === plain(value))) {
      if (s.what.length >= MOST_KINDS) toast(t("what_max", { n: MOST_KINDS }));
      else s.what.push(value);
    }
    whatErr.hidden = true;
    drawWhat();
  }
  function dropWhat(value) {
    s.what = s.what.filter((w) => w !== value);
    drawWhat();
  }
  const box = h("div.tagbox", { onclick: (e) => e.target === box && whatInput.focus() });
  const addTyped = (text) => {
    addWhat(text);
    whatInput.focus();
  };
  const whatMenu = combo({
    input: whatInput, onPick: addTyped, onFree: addTyped,
    source: (text) => {
      const q = plain(text);
      if (!q) return [];
      const hits = kinds.filter((k) => !s.what.includes(k.value) && (k.industry.includes(q) || k.keys.some((key) => key.includes(q))))
        .sort((a, b) => b.own.startsWith(q) - a.own.startsWith(q) || b.own.includes(q) - a.own.includes(q)).slice(0, 7);
      // What was typed comes first, as it is: nobody has to find their trade in our list.
      const known = kinds.some((k) => k.keys.includes(q));
      return [...(known ? [] : [{ label: text, detail: t("what_custom"), value: text }]), ...hits.map(({ label, value }) => ({ label, value }))];
    },
  });
  whatInput.addEventListener("input", () => {
    if (!whatInput.value.includes(",")) return;
    const text = whatInput.value.split(",")[0];
    whatInput.value = "";
    addTyped(text);
  });
  whatInput.addEventListener("keydown", (e) => {
    if (e.key !== "Backspace" || whatInput.value || !s.what.length) return;
    dropWhat(s.what.at(-1));
    whatInput.focus();
  });

  // ---- ... or choose from an industry
  const industries = h("div.pick"), kindList = h("div.checks");
  let industry = config.industries.find((i) => i.kinds.some((k) => s.what.includes(k.en)))?.id ?? null;
  function drawIndustries() {
    const focus = industries.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    industries.replaceChildren(...config.industries.map((i) => {
      const n = i.kinds.filter((k) => s.what.includes(k.en)).length;
      return h("button.trade", {
        type: "button", "data-id": i.id, "aria-expanded": String(i.id === industry),
        onclick: () => { industry = industry === i.id ? null : i.id; drawIndustries(); },
      }, i[lang], n > 0 && h("b", n));
    }));
    if (focus) industries.querySelector(`[data-id="${focus}"]`)?.focus();
    const open = config.industries.find((i) => i.id === industry);
    kindList.hidden = !open;
    if (kindList.dataset.open === industry) {
      kindList.querySelectorAll("input").forEach((input) => (input.checked = s.what.includes(input.value)));
      return;
    }
    kindList.dataset.open = industry;
    kindList.replaceChildren(...(open?.kinds ?? []).map((k) => {
      const input = h("input", {
        type: "checkbox", value: k.en, checked: s.what.includes(k.en),
        onchange: () => (input.checked ? addWhat(k.en) : dropWhat(k.en)),
      });
      return h("label.check", input, k[lang]);
    }));
  }
  function drawWhat() {
    box.replaceChildren(...s.what.map((w) => h("span.tag", typeName(w), h("button.x", {
      type: "button", "aria-label": t("remove", { name: typeName(w) }),
      onclick: () => { dropWhat(w); whatInput.focus(); },
    }))), whatInput);
    whatInput.placeholder = s.what.length ? "" : t("what_example");
    drawIndustries();
    save();
    drawCost();
  }

  const places = placePicker(s, config, () => {
    save();
    drawCost();
  });

  // ---- the rest
  function changed() {
    save();
    const n = ["size", "rating"].filter((k) => s[k] !== "any").length + (s.exclude.length ? 1 : 0) + (s.only_new ? 0 : 1);
    counted.textContent = n ? t("more_set", { n }) : "";
  }
  const tick = (key, label) => {
    const input = h("input", { type: "checkbox", checked: s[key], onchange: () => { s[key] = input.checked; changed(); } });
    return h("label.check", input, label);
  };
  const select = (key, label, options) => {
    const el = h("select", { onchange: () => { s[key] = el.value; changed(); } }, options.map((v) => h("option", { value: v }, t(`${key}_${v}`))));
    el.value = s[key];
    return h("label", h("span.lab", label), el);
  };
  const exclude = h("input", {
    type: "text", value: s.exclude.join(", "), placeholder: t("exclude_example"),
    oninput: () => { s.exclude = exclude.value.split(",").map((w) => w.trim()).filter(Boolean); changed(); },
  });
  const counted = h("span.count");
  const targets = Object.keys(config.targets).map(Number);
  if (!targets.includes(s.target)) s.target = START.target;
  const targetPick = h("div.pick", targets.map((n) => h("label",
    h("input", { type: "radio", name: "target", value: n, checked: n === s.target, onchange: () => { s.target = n; save(); drawCost(); } }), h("span", n))));

  // ---- start
  const button = h("button.go", { type: "submit" }, t("start"));
  const cost = h("p.hint");
  function drawCost() {
    cost.textContent = t("cost", { n: Math.max(config.targets[s.target], s.what.length * s.areas.length) });
  }
  async function submit(e) {
    e.preventDefault();
    if (whatInput.value.trim()) {
      const text = whatInput.value;
      whatInput.value = "";
      addWhat(text);
    }
    whatErr.textContent = t("what_missing");
    whatErr.hidden = s.what.length > 0;
    const placed = places.given(s.what.length > 0);
    if (!s.what.length) return whatInput.focus();
    if (!placed) return;
    button.disabled = true;
    try {
      const { id } = await api("/api/searches", "POST", params());
      go(`#/search/${id}`);
    } catch (err) {
      toast(err.message);
      button.disabled = false;
    }
  }

  const form = h("form.search", { noValidate: true, onsubmit: submit },
    h("div.fields",
      h("h1", t("form_title")),
      h("div", h("label.q", { htmlFor: "what" }, t("what_q")), h("div.combo.what", box, whatMenu), whatErr,
        h("p.or", { id: "or" }, t("trade_q")), h("div", { role: "group", "aria-labelledby": "or" }, industries, kindList)),
      places.node,
      h("fieldset", h("legend.q", t("must_q")),
        h("div.checks.three", tick("need_email", t("must_email")), tick("need_phone", t("must_phone")), tick("need_site", t("must_site")))),
      h("fieldset", h("legend.q", t("target_q")), targetPick),
      h("details.more", h("summary", t("more"), counted),
        h("div.grid2",
          select("size", t("size_q"), ["any", "small", "medium", "large"]),
          select("rating", t("rating_q"), ["any", "high"]),
          h("label.wide", h("span.lab", t("exclude_q")), exclude),
          h("div.wide", tick("only_new", t("only_new")))))),
    h("div.launch", button, cost));

  panel.replaceChildren(form);
  drawWhat();
  places.draw();
  changed();
  if (!config.has_key) toast(t("err_no_key"));
}
