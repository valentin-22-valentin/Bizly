/* global maplibregl */
import { api, h } from "./util.js";
import { lang, t } from "./i18n.js";
import { LABELS, countyTint, nameIn, style } from "./mapstyle.js";
import { isPhone } from "./small.js";

const HOME = { center: [25, 45.9], zoom: 5.9 }; // Romania
const MAX_KM = 100;
const shapes = new Map(); // region id -> {polygons, bbox}
const leads = new Map(); // id -> lead
const PEOPLE = ["#fff4c2", "#ffe27a", "#ffd21f", "#dca400", "#9c7000"]; // few people ... many
let loaded;
export const countiesLoaded = new Promise((done) => (loaded = done));
let ready = false;
let map = null; // stays null if the computer can't show it: the rest of the page still works
let visible = null, pickedId = null, onPick = null, onClick = null, onCounty = null;
let tinted = "RO"; // the country whose counties show
let overCounty = null; // the county under the mouse, if a click would choose it
let crowds = null; // how many people of some kind live in each county
let markers = [], flag = null, tip = null, hint = null, drawing = 0, ants = null;

export function init() {
  try {
    map = new maplibregl.Map({ container: "map", style, ...HOME, maxPitch: 70, minZoom: 2.5, attributionControl: { compact: false } });
  } catch (e) {
    console.warn("No map:", e);
    return Promise.resolve();
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 16, className: "tip", maxWidth: "280px" });
  map.on("click", clicked);
  for (const id of ["pin", "cluster"]) {
    map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", id, () => {
      map.getCanvas().style.cursor = "";
      tip.remove();
    });
  }
  map.on("mousemove", "pin", (e) => {
    const lead = leads.get(e.features[0].properties.id);
    if (lead) tip.setLngLat([lead.lng, lead.lat]).setDOMContent(h("div", h("b", lead.name), lead.phone && h("span", lead.phone))).addTo(map);
  });
  map.on("mousemove", "county", (e) => {
    const { id, properties } = e.features[0];
    if (id !== overCounty) hoverCounty(id);
    if (properties.country !== tinted) map.setPaintProperty("county", "fill-opacity", countyTint((tinted = properties.country)));
    map.getCanvas().style.cursor = "pointer";
    tip.setLngLat(e.lngLat).setDOMContent(h("div", h("b", properties.name))).addTo(map);
  });
  map.on("mousemove", "people", (e) => {
    const { id, properties } = e.features[0];
    if (!crowds?.counts.has(id)) return tip.remove();
    tip.setLngLat(e.lngLat).setDOMContent(h("div", h("b", properties.name), h("span", `${crowds.number(crowds.counts.get(id))} ${crowds.title}`))).addTo(map);
  });
  map.on("mouseleave", "people", () => tip.remove());
  map.on("mouseleave", "county", () => {
    hoverCounty(null);
    map.getCanvas().style.cursor = "";
    tip.remove();
  });
  return new Promise((done) => map.once("style.load", () => {
    ready = true;
    done();
  }));
}

/** The counties that can be chosen right on the map. */
export async function loadCounties(countries) {
  if (!map) return loaded();
  const read = async (file) => {
    try {
      return await (await fetch(`/regions/${file}.json`)).json();
    } catch {
      return []; // they can still be typed
    }
  };
  const [lines, ...files] = await Promise.all(["borders", ...countries.map((code) => code.toLowerCase())].map(read));
  put("borders", [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } }]);
  put("counties", files.flatMap((list, i) => list.map((c) => {
    shapes.set(c.id, { ...c, country: countries[i] });
    return { type: "Feature", properties: { id: c.id, name: c.name, country: countries[i] }, geometry: { type: "MultiPolygon", coordinates: c.polygons } };
  })));
  loaded();
}
function hoverCounty(id) {
  if (overCounty) map.setFeatureState({ source: "counties", id: overCounty }, { hover: false });
  overCounty = id;
  if (id) map.setFeatureState({ source: "counties", id }, { hover: true });
}
function letPickCounties(handler) {
  onCounty = handler;
  if (!handler) hoverCounty(null);
  for (const id of ["county", "county-hot"]) map.setLayoutProperty(id, "visibility", handler ? "visible" : "none");
}

async function clicked(e) {
  const hit = map.queryRenderedFeatures(e.point, { layers: ["pin", "cluster"] })[0];
  if (!hit) {
    const [county] = onCounty ? map.queryRenderedFeatures(e.point, { layers: ["county"] }) : [];
    if (county) return onCounty({ name: county.properties.name, country: county.properties.country, region: county.properties.id });
    return onClick?.({ lat: e.lngLat.wrap().lat, lng: e.lngLat.wrap().lng });
  }
  if (hit.layer.id === "pin") return onPick?.(hit.properties.id);
  const zoom = await map.getSource("leads").getClusterExpansionZoom(hit.properties.cluster_id);
  map.easeTo({ center: hit.geometry.coordinates, zoom: zoom + 0.3, duration: 700 });
}

/** Puts everything written on the map in the current language. */
export function label() {
  document.getElementById("map").setAttribute("aria-label", t("map_label"));
  if (!ready) return;
  LABELS.forEach((id) => map.setLayoutProperty(id, "text-field", nameIn(lang)));
  for (const [cls, key] of [["zoom-in", "zoom_in"], ["zoom-out", "zoom_out"], ["compass", "compass"]]) {
    const b = document.querySelector(`.maplibregl-ctrl-${cls}`);
    b.title = t(key);
    b.setAttribute("aria-label", t(key));
  }
}

// ---- shapes

export async function loadShape(region) {
  if (!shapes.has(region)) shapes.set(region, await api(`/api/regions/${region}`));
}
const features = (list) => ({ type: "FeatureCollection", features: list });
const polygon = (coordinates, properties = {}) => ({ type: "Feature", properties, geometry: { type: "Polygon", coordinates } });
const put = (source, list) => map?.getSource(source).setData(features(list));

const kmEast = (a) => a.radius / (111.32 * Math.cos((a.lat * Math.PI) / 180));
function circle(a) {
  return Array.from({ length: 121 }, (_, i) => {
    const angle = ((i % 120) / 120) * 2 * Math.PI;
    return [a.lng + kmEast(a) * Math.cos(angle), a.lat + (a.radius / 111.32) * Math.sin(angle)];
  });
}
const polygonsOf = (a) => (a.region ? shapes.get(a.region)?.polygons ?? [] : [[circle(a)]]);

function drawShapes(areas) {
  const all = areas.flatMap(polygonsOf);
  put("area", all.map((rings) => polygon(rings)));
  // Everything outside fades a little. With several places the holes could overlap, so then nothing does.
  const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  put("mask", areas.length === 1 && all.length ? [polygon([world, ...all.map((rings) => rings[0])])] : []);
}

function lightUp(opacity, slowly = true) {
  // Up close the ground goes back to grey, so that only the chosen building is yellow.
  const set = (o) => map.setPaintProperty("area-fill", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 11, o, 14, 0]);
  if (!slowly) return set(opacity);
  set(0);
  requestAnimationFrame(() => requestAnimationFrame(() => set(opacity)));
}

export function fit(areas, duration = 1300) {
  if (!map) return;
  const bounds = new maplibregl.LngLatBounds();
  for (const a of areas) {
    if (!a.region) circle(a).forEach((p) => bounds.extend(p));
    else if (shapes.has(a.region)) {
      const [w, s, e, n] = shapes.get(a.region).bbox;
      bounds.extend([w, s]).extend([e, n]);
    }
  }
  map.resize(); // in case a card has just been closed
  if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 56, pitch: 0, bearing: 0, duration });
}

function clear() {
  markers.forEach((m) => m.remove());
  markers = [];
  leads.clear();
  visible = null;
  pickPin(null);
  scan(null);
  tip?.remove();
  hint?.remove();
  hint = null;
  if (crowds) {
    crowds.legend.remove();
    crowds = null;
    map.setLayoutProperty("people", "visibility", "none");
  }
  redraw();
}

async function shapesFor(areas) {
  const mine = ++drawing;
  await Promise.allSettled(areas.filter((a) => a.region).map((a) => loadShape(a.region)));
  return mine === drawing; // false: something else has been drawn meanwhile
}

// ---- the form: areas that can be moved and resized

export async function editAreas(areas, handlers, refit = true) {
  if (!map) return;
  clear();
  onPick = null;
  onClick = handlers.onClick;
  letPickCounties(handlers.onCounty);
  if (!areas.length) {
    hint = h("p.map-hint", t("map_hint"));
    document.getElementById("map").append(hint);
  }
  if (!(await shapesFor(areas))) return;
  drawShapes(areas);
  lightUp(0.82, refit);
  if (refit) {
    if (areas.length) fit(areas);
    else if (isPhone()) {
      map.resize();
      map.fitBounds([[20.2, 43.6], [29.8, 48.3]], { padding: 12, pitch: 0, bearing: 0, duration: 0 }); // it isn't seen yet
    } else if (map.getZoom() > 10) map.flyTo({ ...HOME, pitch: 0, bearing: 0, duration: 2600 });
    else map.easeTo({ ...HOME, pitch: 0, bearing: 0, duration: 900 });
  }
  areas.filter((a) => !a.region).forEach((a) => handles(a, areas, handlers));
}

function handles(a, areas, { onMove, onRadius }) {
  const label = h("span");
  const mid = new maplibregl.Marker({ element: h("div.pin-mid", { title: t("map_move") }), draggable: true }).setLngLat([a.lng, a.lat]).addTo(map);
  const edge = new maplibregl.Marker({ element: h("div.pin-edge", { title: t("map_resize") }, label), draggable: true }).setLngLat([a.lng + kmEast(a), a.lat]).addTo(map);
  markers.push(mid, edge);
  const draw = () => {
    label.textContent = `${Math.round(a.radius)} km`;
    drawShapes(areas);
  };
  a.redraw = () => {
    draw();
    edge.setLngLat([a.lng + kmEast(a), a.lat]);
  };
  label.textContent = `${Math.round(a.radius)} km`;
  mid.on("drag", () => {
    ({ lat: a.lat, lng: a.lng } = mid.getLngLat().wrap());
    a.redraw();
  });
  mid.on("dragend", () => onMove(a));
  edge.on("drag", () => {
    const km = new maplibregl.LngLat(a.lng, a.lat).distanceTo(edge.getLngLat()) / 1000;
    a.radius = Math.min(MAX_KM, Math.max(1, Math.round(km)));
    draw();
    onRadius(a);
  });
  edge.on("dragend", () => edge.setLngLat([a.lng + kmEast(a), a.lat]));
}

// ---- the results: one pin per company

export async function showResults(areas, pick) {
  if (!map) return;
  clear();
  onClick = null;
  onPick = pick;
  letPickCounties(null);
  if (!(await shapesFor(areas))) return;
  drawShapes(areas);
  lightUp(0.5);
  fit(areas);
}

let queued = false;
function redraw() {
  if (!map || queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    put("leads", [...leads.values()].filter((l) => l.lat != null && (!visible || visible.has(l.id)))
      .map((l) => ({ type: "Feature", properties: { id: l.id, status: l.status }, geometry: { type: "Point", coordinates: [l.lng, l.lat] } })));
  });
}

export function putPin(lead, fresh = false) {
  if (!map || lead.lat == null) return;
  leads.set(lead.id, lead);
  redraw();
  if (!fresh) return;
  const ping = new maplibregl.Marker({ element: h("div.ping", h("i")) }).setLngLat([lead.lng, lead.lat]).addTo(map);
  setTimeout(() => ping.remove(), 1400);
}

export function showOnly(ids) {
  visible = ids;
  redraw();
}

export function hoverPin(id) {
  map?.setFilter("pin-hot", ["==", ["get", "id"], id ?? -1]);
}

/** Flies to a company and lights up its building. */
export function pickPin(id) {
  if (!map) return;
  pickedId = id;
  flag?.remove();
  flag = null;
  put("hit", []);
  map.setFilter("pin", ["all", ["!", ["has", "point_count"]], ["!=", ["get", "id"], id ?? -1]]); // the flag stands there instead
  const lead = leads.get(id);
  if (!lead || lead.lat == null) return;
  const at = [lead.lng, lead.lat];
  map.resize(); // the company's card has just taken half of its place
  flag = new maplibregl.Marker({ element: h("div.flag", h("i")), anchor: "bottom" }).setLngLat(at).addTo(map);
  const near = map.getZoom() > 13 && map.getBounds().contains(at);
  map[near ? "easeTo" : "flyTo"]({ center: at, zoom: 16.3, pitch: 58, bearing: -24, duration: near ? 900 : 2200 });
  map.once("idle", () => pickedId === id && put("hit", building(at)));
}

function inside([x, y], rings) {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
  }
  return odd;
}

/** How many metres a spot is from the outline of a building. */
function metresTo([lng, lat], ring) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 111320;
  const points = ring.map(([x, y]) => [(x - lng) * kx, (y - lat) * ky]);
  return Math.min(...points.slice(1).map(([x2, y2], i) => {
    const [x1, y1] = points[i], dx = x2 - x1, dy = y2 - y1;
    const at = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x1 + at * dx, y1 + at * dy);
  }));
}

/** The building at this spot, or the closest one within 25 metres. */
function building(at) {
  let best = null, far = 25;
  for (const f of map.querySourceFeatures("omt", { sourceLayer: "building" })) {
    for (const rings of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const metres = inside(at, rings) ? 0 : metresTo(at, rings[0]);
      if (metres >= far) continue;
      far = metres;
      best = { rings, top: f.properties.render_height || 6 };
    }
  }
  return best ? [lit(best)] : [];
}
function lit(best) {
  // A touch larger than the white building it covers, or the two walls would flicker.
  const [cx, cy] = [0, 1].map((k) => best.rings[0].reduce((sum, p) => sum + p[k], 0) / best.rings[0].length);
  return polygon(best.rings.map((ring) => ring.map(([x, y]) => [cx + (x - cx) * 1.02, cy + (y - cy) * 1.02])), { top: best.top });
}

// ---- ideal customers: how many such people live in each county

export const countiesOf = (country) => [...shapes.values()].filter((c) => c.country === country).map((c) => c.id);
export const countyAt = ({ lat, lng, country }) =>
  [...shapes.values()].find((c) => c.country === country && c.polygons.some((rings) => inside([lng, lat], rings)))?.id;

/** counts: region -> how many people. The more of them, the darker the yellow. */
export async function showPeople(areas, counts, title, number) {
  if (!map) return;
  const first = !crowds;
  clear();
  onClick = onPick = null;
  letPickCounties(null);
  const sorted = [...counts.values()].sort((a, b) => a - b);
  const steps = PEOPLE.slice(-Math.min(PEOPLE.length, sorted.length));
  const limits = steps.slice(1).map((_, i) => sorted[Math.floor(((i + 1) * sorted.length) / steps.length)]);
  const colour = (n) => steps[limits.filter((x) => n >= x).length];
  const legend = h("div.legend", h("b", title), steps.map((c, i) => {
    const el = h("i");
    el.style.background = c;
    return h("span", el, i ? `${number(limits[i - 1])} +` : limits.length ? t("legend_less", { n: number(limits[0]) }) : number(sorted[0]));
  }));
  crowds = { counts, title, number, legend };
  if (sorted.length) {
    document.getElementById("map").append(legend);
    map.setPaintProperty("people", "fill-color", ["match", ["get", "id"], ...[...counts].flatMap(([id, n]) => [id, colour(n)]), "rgba(0,0,0,0)"]);
    map.setLayoutProperty("people", "visibility", "visible");
  }
  if (!(await shapesFor(areas))) return;
  drawShapes(areas);
  put("mask", []);
  lightUp(0, false);
  if (!first) return;
  const around = [...new Set(areas.map((a) => a.country))].flatMap(countiesOf);
  fit(around.length ? around.map((region) => ({ region })) : areas);
}

// ---- the login page: circling over a town, lighting up one building after the other

let town = null;
const PLACES = LABELS.filter((id) => id !== "l-road");
export function showTown(center) {
  if (!ready) return;
  leaveTown();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mine = (town = { glow: [], frame: 0, timer: 0 });
  const view = { center, zoom: 15.7, pitch: 62, bearing: map.getBearing() + 30 };
  put("hit", []);
  for (const id of PLACES) map.setLayoutProperty(id, "visibility", "none"); // the page says where this is
  map.resize();
  if (still) map.jumpTo(view);
  else map.flyTo({ ...view, duration: 4200, curve: 1.5, essential: true });
  const arrived = () => {
    if (town !== mine) return;
    let last = performance.now();
    const turn = (time) => {
      map.setBearing(map.getBearing() + (time - last) * 0.0022);
      last = time;
      mine.frame = requestAnimationFrame(turn);
    };
    if (!still) mine.frame = requestAnimationFrame(turn);
    mine.timer = setInterval(light, 1100);
  };
  const light = () => {
    const { clientWidth: w, clientHeight: hh } = map.getContainer();
    const all = map.queryRenderedFeatures([[w * 0.15, hh * 0.3], [w * 0.85, hh * 0.85]], { layers: ["houses-3d"] });
    const f = all[Math.floor(Math.random() * all.length)];
    if (!f) return;
    const rings = f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates[0];
    mine.glow = [...mine.glow, lit({ rings, top: f.properties.render_height || 6 })].slice(-40);
    put("hit", mine.glow);
  };
  if (still) arrived();
  else map.once("moveend", arrived);
}
export function leaveTown() {
  if (!town) return;
  cancelAnimationFrame(town.frame);
  clearInterval(town.timer);
  town = null;
  map.stop();
  for (const id of PLACES) map.setLayoutProperty(id, "visibility", "visible");
  put("hit", []);
}

/** Shows the rectangle [west, south, east, north] being searched right now. */
export function scan(rect) {
  if (!map) return;
  put("scan", rect ? [polygon([[[rect[0], rect[1]], [rect[2], rect[1]], [rect[2], rect[3]], [rect[0], rect[3]], [rect[0], rect[1]]]])] : []);
  if (!rect) {
    clearInterval(ants);
    ants = null;
  } else if (!ants && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const steps = [[0, 2, 2], [0.5, 2, 1.5], [1, 2, 1], [1.5, 2, 0.5], [2, 2], [0, 0.5, 2, 1.5], [0, 1, 2, 1], [0, 1.5, 2, 0.5]];
    let i = 0;
    ants = setInterval(() => map.setPaintProperty("scan-line", "line-dasharray", steps[i++ % steps.length]), 90);
  }
}
