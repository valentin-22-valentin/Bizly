// How the map looks. Data: OpenFreeMap vector tiles (OpenMapTiles layout).
export const INK = "#15171c", YELLOW = "#ffd21f", PEN = "#1c3fc4", GREEN = "#12703f";

const LAND = "#eff1f0", GREEN_LAND = "#e3e8e3", TOWN = "#e6e8e8", WATER = "#c5d1da", CASING = "#bfc4c9";
const empty = { type: "FeatureCollection", features: [] };
const zoomed = (...stops) => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops];
const road = (...classes) => ["in", ["get", "class"], ["literal", classes]];

function roads(id, filter, minzoom, width) {
  const base = { type: "line", source: "omt", "source-layer": "transportation", filter, minzoom, layout: { "line-cap": "round", "line-join": "round" } };
  const casing = width.map((v, i) => (i % 2 ? v + 1.4 : v));
  return [
    { ...base, id: `${id}-casing`, paint: { "line-color": CASING, "line-width": zoomed(...casing) } },
    { ...base, id, paint: { "line-color": "#fff", "line-width": zoomed(...width) } },
  ];
}

/** The county under the mouse is yellow, the rest of its country a little. */
export const countyTint = (country) => ["case", ["boolean", ["feature-state", "hover"], false], 0.75, ["==", ["get", "country"], country], 0.13, 0];

export const nameIn = (lang) => ["coalesce", ["get", `name:${lang}`], ["get", "name:latin"], ["get", "name"]];

function label(id, sourceLayer, filter, size, extra = {}) {
  return {
    id, type: "symbol", source: "omt", "source-layer": sourceLayer, filter,
    ...(extra.minzoom && { minzoom: extra.minzoom }), ...(extra.maxzoom && { maxzoom: extra.maxzoom }),
    layout: { "text-field": nameIn("en"), "text-font": [extra.font || "Noto Sans Regular"], "text-size": size, "text-max-width": 8, "text-padding": 4, ...extra.layout },
    paint: { "text-color": extra.color || "#3a3e47", "text-halo-color": "rgba(255,255,255,.85)", "text-halo-width": 1.4 },
  };
}

const places = (...classes) => ["in", ["get", "class"], ["literal", classes]];
export const LABELS = ["l-road", "l-water", "l-village", "l-town", "l-city", "l-country"];

export const style = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  light: { anchor: "viewport", color: "#fff", intensity: 0.28, position: [1.2, 210, 35] },
  sources: {
    omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    counties: { type: "geojson", data: empty, promoteId: "id", attribution: "© EuroGeographics, geoBoundaries" },
    borders: { type: "geojson", data: empty },
    area: { type: "geojson", data: empty },
    mask: { type: "geojson", data: empty },
    scan: { type: "geojson", data: empty },
    hit: { type: "geojson", data: empty },
    leads: { type: "geojson", data: empty, cluster: true, clusterRadius: 34, clusterMaxZoom: 12 },
  },
  layers: [
    { id: "land", type: "background", paint: { "background-color": LAND } },
    { id: "green", type: "fill", source: "omt", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": GREEN_LAND, "fill-opacity": 0.8 } },
    { id: "town", type: "fill", source: "omt", "source-layer": "landuse", filter: ["==", ["get", "class"], "residential"], paint: { "fill-color": TOWN } },

    { id: "county", type: "fill", source: "counties", layout: { visibility: "none" },
      paint: { "fill-color": YELLOW, "fill-opacity": countyTint("RO") } },
    { id: "people", type: "fill", source: "counties", layout: { visibility: "none" }, paint: { "fill-color": "rgba(0,0,0,0)", "fill-opacity": 0.92 } },
    { id: "area-fill", type: "fill", source: "area", paint: { "fill-color": YELLOW, "fill-opacity": 0, "fill-opacity-transition": { duration: 700 } } },

    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": WATER } },
    { id: "river", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": WATER, "line-width": zoomed(7, 0.8, 14, 3) } },
    { id: "border-county", type: "line", source: "omt", "source-layer": "boundary", minzoom: 5, filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]], paint: { "line-color": "#a3a9b1", "line-width": 0.9, "line-dasharray": [3, 2] } },
    { id: "border-more", type: "line", source: "borders", minzoom: 5, maxzoom: 11, paint: { "line-color": "#a3a9b1", "line-width": 0.9, "line-dasharray": [3, 2] } }, // counties the tiles leave out
    { id: "houses", type: "fill", source: "omt", "source-layer": "building", minzoom: 13, maxzoom: 14.5, paint: { "fill-color": "#dfe1e1" } },
    { id: "rail", type: "line", source: "omt", "source-layer": "transportation", minzoom: 9, filter: road("rail"), paint: { "line-color": "#a3a9b1", "line-width": 1.1, "line-dasharray": [4, 2] } },
    ...roads("road-small", road("minor", "service"), 12.5, [12.5, 0.6, 15, 5, 18, 16]),
    ...roads("road-mid", road("secondary", "tertiary"), 9.5, [9.5, 0.5, 14, 4, 18, 22]),
    ...roads("road-main", road("primary", "trunk"), 7, [7, 0.6, 10, 2, 14, 6, 18, 28]),
    ...roads("road-motor", road("motorway"), 5, [5, 0.8, 8, 2, 14, 8, 18, 32]),
    { id: "border-country", type: "line", source: "omt", "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": "#767c86", "line-width": zoomed(3, 0.8, 8, 1.8) } },

    { id: "mask", type: "fill", source: "mask", paint: { "fill-color": LAND, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.55, 14, 0] } },
    { id: "area-line", type: "line", source: "area", layout: { "line-join": "round" }, paint: { "line-color": INK, "line-width": 2.5 } },
    { id: "county-hot", type: "line", source: "counties", layout: { visibility: "none", "line-join": "round" }, paint: { "line-color": INK, "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 1.8, 0.4], "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 1, 0.4] } },
    { id: "scan-fill", type: "fill", source: "scan", paint: { "fill-color": "#fff", "fill-opacity": 0.45 } },
    { id: "scan-line", type: "line", source: "scan", paint: { "line-color": INK, "line-width": 2, "line-dasharray": [2, 2] } },

    label("l-road", "transportation_name", ["!=", ["get", "class"], "path"], 11.5, { minzoom: 14, layout: { "symbol-placement": "line" } }),
    label("l-water", "water_name", true, 12, { minzoom: 5, font: "Noto Sans Italic", color: "#5f7585" }),
    label("l-village", "place", places("village", "suburb"), zoomed(11, 11, 15, 14), { minzoom: 11 }),
    label("l-town", "place", places("town"), zoomed(8, 11, 14, 17), { minzoom: 8 }),
    label("l-city", "place", places("city"), zoomed(4, 11, 8, 14.5, 13, 22), { minzoom: 4, font: "Noto Sans Bold", color: INK }),
    label("l-country", "place", places("country"), zoomed(2, 11, 6, 17), { maxzoom: 6.5, font: "Noto Sans Bold", color: "#767c86", layout: { "text-transform": "uppercase", "text-letter-spacing": 0.12 } }),

    { id: "houses-3d", type: "fill-extrusion", source: "omt", "source-layer": "building", minzoom: 14, filter: ["!=", ["get", "hide_3d"], true],
      paint: { "fill-extrusion-color": "#f4f4f1", "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15, ["coalesce", ["get", "render_height"], 6]], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.92 } },
    { id: "hit", type: "fill-extrusion", source: "hit", paint: { "fill-extrusion-color": YELLOW, "fill-extrusion-height": ["+", ["get", "top"], 0.6], "fill-extrusion-base": 0, "fill-extrusion-opacity": 1 } },

    { id: "pin-hot", type: "circle", source: "leads", maxzoom: 14, filter: ["==", ["get", "id"], -1], paint: { "circle-radius": 13, "circle-color": YELLOW, "circle-stroke-color": INK, "circle-stroke-width": 3 } },
    { id: "pin", type: "circle", source: "leads", filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-radius": zoomed(5, 5, 12, 8),
        "circle-color": ["match", ["get", "status"], "liked", PEN, "contacted", GREEN, "dropped", "#fff", INK],
        "circle-stroke-color": ["match", ["get", "status"], "dropped", "#878c97", "#fff"], "circle-stroke-width": 2,
      } },
    { id: "cluster", type: "circle", source: "leads", filter: ["has", "point_count"], paint: { "circle-color": INK, "circle-radius": ["step", ["get", "point_count"], 15, 10, 19, 40, 25], "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 } },
    { id: "cluster-count", type: "symbol", source: "leads", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": YELLOW } },
  ],
};
