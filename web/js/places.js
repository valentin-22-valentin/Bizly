import { api, h, plain, toast } from "./util.js";
import { areaName, countryName, t } from "./i18n.js";
import { combo } from "./combo.js";
import { isPhone, mapSays, openMap } from "./small.js";
import * as map from "./map.js";

const MOST_PLACES = 6, MAX_KM = 100;

/** The question "Where?": places are typed, or chosen on the map. They go into s.areas. */
export function placePicker(s, config, changed) {
  const whereErr = h("p.err", { hidden: true, role: "alert" });
  const whereInput = h("input", { type: "text", id: "where", placeholder: t("where_example") });
  const areaList = h("ul.areas");
  const countries = config.countries.map((code) => ({
    value: { name: "", country: code, region: `C-${code}` }, label: countryName(code), detail: t("whole_country"),
    keys: ["en", "ro", "hu"].map((l) => plain(countryName(code, l))),
  }));
  async function addArea(a) {
    if (s.areas.some((x) => a.region && x.region === a.region)) return;
    if (s.areas.length >= MOST_PLACES) return toast(t("where_max", { n: MOST_PLACES }));
    whereErr.hidden = true;
    if (a.region) {
      whereInput.placeholder = t("where_loading");
      try {
        await map.loadShape(a.region);
      } catch (e) {
        return toast(e.message);
      } finally {
        whereInput.placeholder = t("where_example");
      }
      if (!node.isConnected) return;
    }
    const { detail, ...area } = a;
    s.areas.push(area);
    drawAreas();
  }
  const whereMenu = combo({
    input: whereInput, delay: 250, onPick: addArea,
    source: async (text) => {
      const q = plain(text);
      if (q.length < 2) return countries.slice(0, 10);
      const own = countries.filter((c) => c.keys.some((k) => k.startsWith(q)));
      try {
        const found = (await api(`/api/places?q=${encodeURIComponent(text)}`)).map((p) => ({ label: p.name, detail: p.detail, value: p }));
        whereErr.hidden = own.length + found.length > 0;
        whereErr.textContent = t("where_none");
        return [...own, ...found];
      } catch (e) {
        whereErr.textContent = e.message;
        whereErr.hidden = own.length > 0;
        return own;
      }
    },
  });
  async function nameIt(a) {
    try {
      const found = await api(`/api/reverse?lat=${a.lat}&lng=${a.lng}`);
      if (found) Object.assign(a, { name: found.name, country: found.country });
    } catch { /* keeps the name it had */ }
    if (node.isConnected && s.areas.includes(a)) drawAreas(false);
  }
  function drawAreas(refit = true) {
    const sync = new Map();
    areaList.replaceChildren(...s.areas.map((a) => {
      const remove = h("button.x", {
        type: "button", "aria-label": t("remove", { name: areaName(a) }),
        onclick: () => { s.areas = s.areas.filter((x) => x !== a); drawAreas(); if (!isPhone()) whereInput.focus(); },
      });
      if (a.region) return h("li.whole", h("b", areaName(a)), h("span", t(a.region.startsWith("C-") ? "whole_country" : "whole_region")), remove);
      const out = h("output");
      const slider = h("input", { type: "range", min: 1, max: MAX_KM, "aria-label": t("where_radius", { name: areaName(a) }) });
      const show = () => {
        slider.value = a.radius;
        out.textContent = `${Math.round(a.radius)} km`;
        slider.style.setProperty("--fill", `${((a.radius - 1) / (MAX_KM - 1)) * 100}%`);
      };
      slider.addEventListener("input", () => { a.radius = Number(slider.value); show(); a.redraw?.(); });
      slider.addEventListener("change", () => { changed(); map.fit(s.areas, 600); });
      show();
      sync.set(a, show);
      return h("li", h("b", areaName(a)), slider, out, remove);
    }));
    map.editAreas(s.areas, {
      onMove: (a) => { changed(); nameIt(a); },
      onRadius: (a) => { sync.get(a)(); changed(); },
      // Not while there is a circle: then a click on the map is for the circle.
      onCounty: s.areas.every((a) => a.region) && ((county) => {
        const had = s.areas.some((a) => a.region === county.region);
        s.areas = s.areas.filter((a) => a.region !== `C-${county.country}`); // one county instead of the whole country
        if (!had && s.areas.length >= MOST_PLACES) return toast(t("where_max", { n: MOST_PLACES }));
        s.areas = had ? s.areas.filter((a) => a.region !== county.region) : [...s.areas, county];
        whereErr.hidden = true;
        drawAreas(false);
      }),
      onClick: ({ lat, lng }) => {
        if (s.areas.length) return;
        s.areas.push({ name: "", lat, lng, radius: 15, country: "" });
        whereErr.hidden = true;
        drawAreas();
        nameIt(s.areas.at(-1));
      },
    }, refit);
    mapSays(s.areas.map(areaName).join(", ") || t("map_tap"));
    changed();
  }

  const node = h("div", h("label.q", { htmlFor: "where" }, t("where_q")), h("div.combo.where", whereInput, whereMenu), whereErr, areaList,
    h("button.btn.onmap", { type: "button", onclick: openMap }, t("map_choose")));
  return {
    node, draw: drawAreas,
    /** Is there a place? If not, says so. */
    given(focus) {
      whereErr.textContent = t("where_missing");
      whereErr.hidden = s.areas.length > 0;
      if (!s.areas.length && focus) whereInput.focus();
      return s.areas.length > 0;
    },
  };
}
