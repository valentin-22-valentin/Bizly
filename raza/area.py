"""Where to search: a circle on the map, or a county or country with its real border."""

from __future__ import annotations

import asyncio
import json
import math
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import aiohttp

from .catalog import COUNTRIES

NOMINATIM = "https://nominatim.openstreetmap.org"
USER_AGENT = {"User-Agent": "raza-local/1.0"}
KM_PER_DEGREE = 111.32
ROOT = Path(__file__).resolve().parent.parent

Ring = list[list[float]]  # [[lng, lat], ...]


def distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2)
    return 12742 * math.asin(math.sqrt(a))


@dataclass(frozen=True)
class Rect:
    south: float
    west: float
    north: float
    east: float

    @classmethod
    def around(cls, lat: float, lng: float, km: float) -> "Rect":
        dlat = km / KM_PER_DEGREE
        dlng = km / (KM_PER_DEGREE * max(0.05, math.cos(math.radians(lat))))
        return cls(max(-90, lat - dlat), max(-180, lng - dlng), min(90, lat + dlat), min(180, lng + dlng))

    def quarters(self) -> list["Rect"]:
        lat, lng = (self.south + self.north) / 2, (self.west + self.east) / 2
        return [Rect(self.south, self.west, lat, lng), Rect(self.south, lng, lat, self.east),
                Rect(lat, self.west, self.north, lng), Rect(lat, lng, self.north, self.east)]

    def has(self, lat: float, lng: float) -> bool:
        return self.south <= lat <= self.north and self.west <= lng <= self.east


class Circle:
    max_splits = 3

    def __init__(self, params: dict) -> None:
        self.country: str = params["country"]
        self._lat, self._lng, self._km = params["lat"], params["lng"], params["radius"]
        self.rect = Rect.around(self._lat, self._lng, self._km)

    def contains(self, lat: float, lng: float) -> bool:
        return distance_km(self._lat, self._lng, lat, lng) <= self._km

    def touches(self, r: Rect) -> bool:
        return self.contains(min(max(self._lat, r.south), r.north), min(max(self._lng, r.west), r.east))


class Region:
    max_splits = 5

    def __init__(self, params: dict, shape: dict) -> None:
        self.country: str = params["country"]
        self._rings: list[Ring] = [ring for polygon in shape["polygons"] for ring in polygon]
        west, south, east, north = shape["bbox"]
        self.rect = Rect(south, west, north, east)

    def contains(self, lat: float, lng: float) -> bool:
        inside = False  # even-odd rule, so holes need no special care
        for ring in self._rings:
            x1, y1 = ring[-1]
            for x2, y2 in ring:
                if (y1 > lat) != (y2 > lat) and lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                    inside = not inside
                x1, y1 = x2, y2
        return inside

    def touches(self, r: Rect) -> bool:
        return (any(r.has(y, x) for ring in self._rings for x, y in ring)
                or self.contains((r.south + r.north) / 2, (r.west + r.east) / 2))


# A country, a county that comes with the program, or an OpenStreetMap relation/way.
REGION_ID = re.compile(r"C-[A-Z]{2}|N-[A-Z]{2}[A-Z0-9]{1,4}|[RW]\d{1,12}")


def is_region_id(value: object) -> bool:
    return (isinstance(value, str) and bool(REGION_ID.fullmatch(value))
            and (not value.startswith("C-") or value[2:] in COUNTRIES))


class RegionError(Exception):
    pass


@lru_cache
def ready_regions() -> dict[str, dict]:
    """Counties that come with the program: the map shows them before anything is searched."""
    return {region["id"]: {**region, "country": code} for code in COUNTRIES
            for region in json.loads((ROOT / "web" / "regions" / f"{code.lower()}.json").read_text(encoding="utf-8"))}


class Regions:
    """Borders from OpenStreetMap, kept on disk: each is downloaded once."""

    def __init__(self, folder: Path) -> None:
        self._folder = folder
        self._one_at_a_time = asyncio.Lock()

    async def get(self, session: aiohttp.ClientSession, region: str) -> dict:
        if region in (ready := ready_regions()):
            return ready[region]
        if region.startswith("N-"):
            raise RegionError(f"unknown region {region}")
        path = self._folder / f"{region}.json"
        async with self._one_at_a_time:
            try:
                return json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
            shape = await self._download(session, region)
            self._folder.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(shape), encoding="utf-8")
            await asyncio.sleep(1)  # Nominatim allows one request a second
            return shape

    @staticmethod
    async def _download(session: aiohttp.ClientSession, region: str) -> dict:
        params = {"format": "jsonv2", "polygon_geojson": "1"}
        if region.startswith("C-"):
            path = "/search"
            params |= {"country": COUNTRIES[region[2:]], "countrycodes": region[2:].lower(),
                       "featureType": "country", "limit": "1", "polygon_threshold": "0.02"}
        else:
            path = "/lookup"
            params |= {"osm_ids": region, "polygon_threshold": "0.003"}
        try:
            async with session.get(NOMINATIM + path, params=params, headers=USER_AGENT,
                                   timeout=aiohttp.ClientTimeout(total=25)) as resp:
                if resp.status != 200:
                    raise RegionError(f"HTTP {resp.status}")
                found = await resp.json(content_type=None)
            geo = found[0]["geojson"]
        except (aiohttp.ClientError, TimeoutError, ValueError, LookupError, TypeError) as exc:
            raise RegionError(str(exc)) from exc
        if geo["type"] not in ("Polygon", "MultiPolygon"):
            raise RegionError("no border")
        return tidy([geo["coordinates"]] if geo["type"] == "Polygon" else geo["coordinates"])


def bbox(ring: Ring) -> tuple[float, float, float, float]:
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    return min(xs), min(ys), max(xs), max(ys)


def tidy(polygons: list[list[Ring]]) -> dict:
    """The mainland and what lies near it. Without this, France would reach to Tahiti."""
    def size(polygon: list[Ring]) -> float:
        w, s, e, n = bbox(polygon[0])
        return (e - w) * (n - s)

    polygons = sorted(polygons, key=size, reverse=True)
    w, s, e, n = bbox(polygons[0][0])
    near = []
    for polygon in polygons:
        pw, ps, pe, pn = bbox(polygon[0])
        if pw >= w - 5 and pe <= e + 5 and ps >= s - 5 and pn <= n + 5:
            near.append([[[round(x, 4), round(y, 4)] for x, y in ring] for ring in polygon])
    near = near[:60]
    boxes = [bbox(p[0]) for p in near]
    return {"polygons": near, "bbox": [min(b[0] for b in boxes), min(b[1] for b in boxes),
                                       max(b[2] for b in boxes), max(b[3] for b in boxes)]}
