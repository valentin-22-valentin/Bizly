"""Local web server: the page in ../web plus a small JSON API. Listens on this computer only."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import os
import re
import secrets
import time
import unicodedata
from pathlib import Path
from urllib.parse import quote, urlparse

import aiohttp
from aiohttp import web
from dotenv import load_dotenv

from . import advice, assistant, auth, avatar, catalog, client, export, finance, guard
from .area import USER_AGENT, RegionError, Regions, is_region_id, ready_regions
from .db import Database, DatabaseDown, now
from .engine import Config, UsageCounter
from .gemini import AiBusy
from .runner import Runner

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
PHOTON = "https://photon.komoot.io"
PHOTON_REST = 120  # seconds to leave it alone after it has failed
OPEN_METEO = "https://geocoding-api.open-meteo.com/v1/search"  # used meanwhile
LAYERS = [("layer", x) for x in ("city", "district", "locality", "county", "state")]

log = logging.getLogger("raza")
routes = web.RouteTableDef()
DB = web.AppKey("db", Database)
RUNNER = web.AppKey("runner", Runner)
CFG = web.AppKey("cfg", Config)
USAGE = web.AppKey("usage", UsageCounter)
REGIONS = web.AppKey("regions", Regions)
HTTP = web.AppKey("http", aiohttp.ClientSession)
THROTTLE = web.AppKey("throttle", auth.Throttle)

INVITE = web.AppKey("invite", str)
CLIENT = web.AppKey("client", client.Client)
PACE = web.AppKey("pace", guard.Pace)

SHARED_HOST = ".trycloudflare.com"  # the program seen from outside through a Cloudflare tunnel
RESERVE = 200  # Google lookups a month that visitors from outside can't use up
# Only our own scripts run, whatever text ends up on a page. The map's pictures and letters come from elsewhere.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; "
       "worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")
FOR_ANYONE = {"/api/me", "/api/login", "/api/register"}  # everything else in the API needs a login


class BadInput(Exception):
    """str() is a code; the page turns it into a sentence (err_* in web/lang)."""


@web.middleware
async def gate(request: web.Request, handler):
    """Only pages served by this very program may talk to it."""
    host = (urlparse("//" + request.headers.get("Host", "")).hostname or "").lower()
    request["outside"] = host.endswith(SHARED_HOST)
    if host not in ("localhost", "127.0.0.1") and not request["outside"]:
        raise web.HTTPForbidden(text="Only available on this computer.")
    origin = request.headers.get("Origin")
    if request.method not in ("GET", "HEAD") and origin and urlparse(origin).netloc != request.headers["Host"]:
        raise web.HTTPForbidden(text="Request from another website.")
    try:
        if request.path.startswith("/api/"):
            token = request.cookies.get(request.app[CLIENT].cookie)
            request["user"] = request.app[DB].session_user(auth.fingerprint(token)) if token else None
            if not request["user"] and not (request.path in FOR_ANYONE and request.method != "PATCH"):
                return web.json_response({"error": "login"}, status=401)
        resp = await handler(request)
    except BadInput as exc:
        return web.json_response({"error": str(exc)}, status=400)
    except DatabaseDown:
        log.exception("No database")
        return web.json_response({"error": "database"}, status=503)
    except web.HTTPNotFound:
        if request.path.startswith("/api/"):
            return web.json_response({"error": "gone"}, status=404)
        raise
    resp.headers.setdefault("Cache-Control", "no-cache")
    resp.headers.setdefault("Content-Security-Policy", CSP)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    return resp


async def body_of(request: web.Request) -> dict:
    try:
        data = await request.json()
    except ValueError:
        raise BadInput("bad_request")
    if not isinstance(data, dict):
        raise BadInput("bad_request")
    return data


def search_of(request: web.Request) -> dict:
    search = request.app[DB].search(int(request.match_info["id"]))
    if not search or search["user_id"] != request["user"]["id"]:
        raise web.HTTPNotFound()
    return search


def lead_of(request: web.Request) -> dict:
    lead = request.app[DB].lead(request["user"]["id"], int(request.match_info["id"]))
    if not lead:
        raise web.HTTPNotFound()
    return lead


def quota(request: web.Request) -> dict:
    app = request.app
    return {"used": app[USAGE].this_month, "limit": app[CFG].places_budget - (RESERVE if request["outside"] else 0)}


# ---- checking what the form sent


def words(value: object, limit: int) -> list[str]:
    if not isinstance(value, list):
        return []
    out = [" ".join(v.split())[:60] for v in value if isinstance(v, str)]
    return list(dict.fromkeys(v for v in out if v))[:limit]


def one_of(data: dict, key: str, allowed, default):
    value = data.get(key, default)
    return value if isinstance(value, (str, int)) and value in allowed else default


def read_profile(data: dict, industry: str | None) -> dict:
    what, buyers, tried = (" ".join(guard.tidy(data[k], 400).split()) if isinstance(data.get(k), str) else "" for k in ("what", "buyers", "tried"))
    if len(what) < 3:
        raise BadInput("need_sell")
    if any(guard.attack(x, ("override", "secrets", "markup", "code")) for x in (what, buyers, tried)):
        raise BadInput("ai_blocked")
    names = {id_: en for id_, (en, _), _ in catalog.INDUSTRIES}
    return {"what": what, "buyers": buyers, "areas": read_areas(data), "price": one_of(data, "price", avatar.PRICES, "mid"),
            "tried": tried, "budget": one_of(data, "budget", advice.BUDGETS, "small"),
            "lang": one_of(data, "lang", catalog.LANGUAGES, "en"), "industry": names.get(industry or "", "")}


def read_areas(data: dict) -> list[dict]:
    areas = []
    for a in (data.get("areas") or [])[:6]:
        if not isinstance(a, dict):
            raise BadInput("bad_request")
        country = str(a.get("country") or "").upper()
        place = {"name": str(a.get("name") or "")[:80], "country": country if re.fullmatch("[A-Z]{2}", country) else ""}
        if a.get("region"):
            if not is_region_id(a["region"]):
                raise BadInput("bad_request")
            areas.append({**place, "region": a["region"]})
            continue
        try:
            lat, lng, radius = float(a["lat"]), float(a["lng"]), float(a["radius"])
        except (KeyError, TypeError, ValueError):
            raise BadInput("bad_request")
        if not (all(map(math.isfinite, (lat, lng, radius))) and -90 <= lat <= 90 and -180 <= lng <= 180):
            raise BadInput("bad_request")
        areas.append({**place, "lat": lat, "lng": lng, "radius": min(max(radius, 1), 100)})
    if not areas:
        raise BadInput("need_where")
    return areas


def read_params(data: dict) -> dict:
    what = words(data.get("what"), 10)
    if not what:
        raise BadInput("need_what")
    areas = read_areas(data)
    return {
        "what": what, "areas": areas,
        "lang": one_of(data, "lang", catalog.LANGUAGES, "en"),
        "need_email": bool(data.get("need_email")), "need_phone": bool(data.get("need_phone")),
        "need_site": bool(data.get("need_site")),
        "only_new": bool(data.get("only_new", True)),
        "size": one_of(data, "size", catalog.SIZES, "any"),
        "rating": one_of(data, "rating", {"any", "high"}, "any"),
        "exclude": words(data.get("exclude"), 20),
        "target": one_of(data, "target", catalog.TARGETS, 50),
    }


# ---- accounts


MODES = ["b2b", "b2c"]


def me(user: dict | None) -> dict:
    if not user:
        return {"user": None}
    return {"user": {"name": user["username"], "lang": user["lang"], "mode": user["mode"],
                     "form": json.loads(user["form"] or "{}"), "people": json.loads(user["people_form"] or "{}")}}


def let_in(request: web.Request, uid: int, action: str) -> web.Response:
    db, token = request.app[DB], auth.new_token()
    db.start_session(uid, auth.fingerprint(token), auth.SESSION_DAYS)
    db.log(uid, action)
    resp = web.json_response(me(db.session_user(auth.fingerprint(token))))
    resp.set_cookie(request.app[CLIENT].cookie, token, max_age=auth.SESSION_DAYS * 86400, httponly=True, samesite="Lax", secure=request["outside"])
    return resp


async def name_and_password(request: web.Request) -> tuple[dict, str, str]:
    data = await body_of(request)
    name, password = data.get("username"), data.get("password")
    if not isinstance(name, str) or not isinstance(password, str) or len(password) > auth.MAX_PASSWORD:
        raise BadInput("wrong_login")
    return data, unicodedata.normalize("NFC", name).strip()[:100], password


@routes.get("/api/me")
async def who_am_i(request: web.Request) -> web.Response:
    c = request.app[CLIENT]
    brand = {"brand": {"name": c.name, "parts": c.parts}}
    if request["user"]:
        return web.json_response({**me(request["user"]), **brand})
    return web.json_response({
        "user": None, **brand, "invite": request["outside"],
        "industries": [{"id": id_, "en": en, "ro": ro} for id_, (en, ro), _ in catalog.INDUSTRIES]})


@routes.patch("/api/me")
async def save_me(request: web.Request) -> web.Response:
    """The form as it stands and the language, so they are the same on the next visit."""
    data, fields = await body_of(request), {}
    for key, column in (("form", "form"), ("people", "people_form")):
        if isinstance(data.get(key), dict):
            fields[column] = json.dumps(data[key], ensure_ascii=False)
            if len(fields[column]) > 50_000:
                raise BadInput("bad_request")
    if one_of(data, "mode", MODES, None):
        fields["mode"] = data["mode"]
    if one_of(data, "lang", catalog.LANGUAGES, None):
        fields["lang"] = data["lang"]
    if fields:
        request.app[DB].update_user(request["user"]["id"], **fields)
    return web.json_response({})


@routes.post("/api/register")
async def register(request: web.Request) -> web.Response:
    data, name, password = await name_and_password(request)
    if request["outside"]:  # the whole internet could get here: only those who were given the code may join
        throttle, key = request.app[THROTTLE], f"invite {request.headers.get('CF-Connecting-IP', '')}"
        if throttle.blocked(key):
            raise BadInput("too_many")
        if not secrets.compare_digest(str(data.get("invite", "")).strip().upper().encode(), request.app[INVITE].encode()):
            throttle.failed(key)
            raise BadInput("invite_bad")
    if not auth.USERNAME.fullmatch(name):
        raise BadInput("username_bad")
    if len(password) < auth.MIN_PASSWORD:
        raise BadInput("password_short")
    hashed = await asyncio.to_thread(auth.hash_password, password)
    uid = request.app[DB].create_user(name, hashed, one_of(data, "lang", catalog.LANGUAGES, "en"),
                                       one_of(data, "mode", MODES, "b2b"), one_of(data, "industry", [i[0] for i in catalog.INDUSTRIES], None))
    if not uid:
        raise BadInput("username_taken")
    return let_in(request, uid, "register")


@routes.post("/api/login")
async def log_in(request: web.Request) -> web.Response:
    data, name, password = await name_and_password(request)
    throttle, key = request.app[THROTTLE], name.casefold()
    if throttle.blocked(key):
        raise BadInput("too_many")
    throttle.failed(key)  # until proven otherwise, so that many tries at once are counted too
    user = request.app[DB].user_named(name)
    right = await asyncio.to_thread(auth.check_password, password, user["password_hash"] if user else auth.NOBODY)
    if not user or not right:
        raise BadInput("wrong_login")
    throttle.passed(key)
    if one_of(data, "mode", MODES, None):
        request.app[DB].update_user(user["id"], mode=data["mode"])
    return let_in(request, user["id"], "login")


@routes.post("/api/logout")
async def log_out(request: web.Request) -> web.Response:
    request.app[DB].end_session(auth.fingerprint(request.cookies[request.app[CLIENT].cookie]))
    request.app[DB].log(request["user"]["id"], "logout")
    resp = web.json_response({})
    resp.del_cookie(request.app[CLIENT].cookie)
    return resp


# ---- searches and companies


@routes.get("/api/config")
async def get_config(request: web.Request) -> web.Response:
    return web.json_response({
        "industries": [{"id": id_, "en": g_en, "ro": g_ro, "kinds": [{"en": en, "ro": ro, "hu": hu} for en, ro, hu in kinds]}
                       for id_, (g_en, g_ro), kinds in catalog.INDUSTRIES],
        "countries": list(catalog.COUNTRIES),
        "targets": catalog.TARGETS, "statuses": catalog.STATUSES,
        "quota": quota(request), "has_key": bool(request.app[CFG].places_api_key),
    })


photon_failed = -PHOTON_REST


async def photon(app: web.Application, path: str, params: list) -> list[dict]:
    global photon_failed
    if time.monotonic() - photon_failed < PHOTON_REST:
        raise BadInput("geocoder")
    try:
        async with app[HTTP].get(PHOTON + path, params=params, headers=USER_AGENT,
                                 timeout=aiohttp.ClientTimeout(total=4)) as resp:
            if resp.status != 200:
                raise aiohttp.ClientError(f"HTTP {resp.status}")
            features = (await resp.json(content_type=None)).get("features", [])
    except (aiohttp.ClientError, TimeoutError, ValueError):
        photon_failed = time.monotonic()
        raise BadInput("geocoder")
    out, seen = [], set()
    for f in features:
        p, (lng, lat) = f["properties"], f["geometry"]["coordinates"]
        name = p.get("name") or p.get("city") or p.get("county")
        if not name or p.get("osm_key") not in ("place", "boundary"):
            continue  # power plants and factories are "localities" too
        if p.get("countrycode") == "RO" and p.get("type") == "county":
            name = f"Județul {name}"  # else Cluj the county and Cluj the city look alike
        region = p.get("county") if p.get("countrycode") in ("RO", "HU") else p.get("state")
        detail = ", ".join(dict.fromkeys(x for x in (p.get("city"), region, p.get("country")) if x and x != name))
        if (name, detail) in seen:
            continue
        seen.add((name, detail))
        if p.get("type") in ("county", "state") and p.get("osm_type") in ("R", "W"):
            out.append({"name": name, "detail": detail, "country": p.get("countrycode", ""),
                        "region": f"{p['osm_type']}{p['osm_id']}"})
            continue
        radius = 10
        if ext := p.get("extent"):  # west, north, east, south
            radius = round(max((ext[1] - ext[3]) * 111, (ext[2] - ext[0]) * 111 * math.cos(math.radians(lat))) / 2)
        out.append({"name": name, "detail": detail, "lat": lat, "lng": lng,
                    "country": p.get("countrycode", ""), "radius": min(max(radius, 3), 50)})
    return out[:6]


async def open_meteo(app: web.Application, q: str) -> list[dict]:
    try:
        async with app[HTTP].get(OPEN_METEO, params={"name": q, "count": 20, "language": "ro"}, headers=USER_AGENT,
                                 timeout=aiohttp.ClientTimeout(total=5)) as resp:
            if resp.status != 200:
                raise aiohttp.ClientError(f"HTTP {resp.status}")
            towns = (await resp.json(content_type=None)).get("results", [])
    except (aiohttp.ClientError, TimeoutError, ValueError):
        raise BadInput("geocoder")

    def bare(text: str) -> str:
        return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()

    counties = [{"name": r["name"], "detail": catalog.COUNTRIES[r["country"]], "country": r["country"], "region": r["id"]}
                for r in ready_regions().values() if any(w.startswith(bare(q)) for w in [bare(r["name"]), *bare(r["name"]).split()])]
    towns = [c for c in towns if c.get("feature_code", "").startswith("PPL") and c.get("country_code")]
    towns.sort(key=lambda c: (c["country_code"] != "RO", c["country_code"] not in catalog.COUNTRIES))
    towns = [{"name": c["name"], "detail": ", ".join(x for x in (c.get("admin1"), c.get("country")) if x),
              "lat": c["latitude"], "lng": c["longitude"], "country": c["country_code"],
              "radius": 15 if c.get("population", 0) > 300_000 else 8} for c in towns]
    counties.sort(key=lambda c: c["country"] != "RO")
    home = [x for x in towns + counties if x["country"] == "RO"]
    return (home + [x for x in counties + towns if x["country"] != "RO"])[:6]


@routes.get("/api/places")
async def find_place(request: web.Request) -> web.Response:
    q = request.query.get("q", "").strip()[:80]
    if len(q) < 2:
        return web.json_response([])
    # Romania first, but Dallas is still found when that is what was typed.
    params = [("q", q), ("limit", "15"), ("lat", "45.9"), ("lon", "25.0"), ("zoom", "5"),
              ("location_bias_scale", "0.7"), *LAYERS]
    try:
        return web.json_response(await photon(request.app, "/api/", params))
    except BadInput:
        return web.json_response(await open_meteo(request.app, q))


@routes.get("/api/reverse")
async def name_place(request: web.Request) -> web.Response:
    try:
        lat, lng = float(request.query["lat"]), float(request.query["lng"])
    except (KeyError, ValueError):
        raise BadInput("bad_request")
    found = await photon(request.app, "/reverse", [("lat", lat), ("lon", lng), ("limit", "1"), ("radius", "15"), *LAYERS[:3]])
    return web.json_response(found[0] if found else None)


@routes.get("/api/regions/{id}")
async def get_region(request: web.Request) -> web.Response:
    region = request.match_info["id"]
    if not is_region_id(region):
        raise web.HTTPNotFound()
    try:
        return web.json_response(await request.app[REGIONS].get(request.app[HTTP], region))
    except RegionError:
        raise BadInput("border")


@routes.get("/api/searches")
async def list_searches(request: web.Request) -> web.Response:
    return web.json_response(request.app[DB].searches(request["user"]["id"]))


@routes.post("/api/searches")
async def start_search(request: web.Request) -> web.Response:
    app = request.app
    params = read_params(await body_of(request))
    if not app[CFG].places_api_key:
        raise BadInput("no_key")
    q = quota(request)
    if q["used"] >= q["limit"]:
        raise BadInput("budget")
    uid = request["user"]["id"]
    sid = app[DB].create_search(uid, params)
    app[RUNNER].submit(uid, sid)
    return web.json_response({"id": sid}, status=201)


@routes.get(r"/api/searches/{id:\d+}")
async def get_search(request: web.Request) -> web.Response:
    app, search = request.app, search_of(request)
    after = request.query.get("after", "0")
    search["leads"] = app[DB].leads(search["id"], int(after) if after.isdigit() else 0)
    if live := app[RUNNER].live_stats(search["id"]):
        search["stats"] = live
    search["quota"] = quota(request)
    return web.json_response(search)


@routes.post(r"/api/searches/{id:\d+}/stop")
async def stop_search(request: web.Request) -> web.Response:
    sid = search_of(request)["id"]
    request.app[RUNNER].stop(sid)
    request.app[DB].log(request["user"]["id"], "stop", search=sid)
    return web.json_response({})


@routes.delete(r"/api/searches/{id:\d+}")
async def delete_search(request: web.Request) -> web.Response:
    search, db = search_of(request), request.app[DB]
    sid, p = search["id"], search["params"]
    request.app[RUNNER].stop(sid)
    await request.app[RUNNER].wait_stopped(sid)
    db.delete_search(sid)
    db.log(request["user"]["id"], "delete", f"{', '.join(p['what'])}: {', '.join(a['name'] or a['country'] for a in p['areas'])}", sid)
    return web.json_response({})


@routes.patch(r"/api/leads/{id:\d+}")
async def patch_lead(request: web.Request) -> web.Response:
    data, fields, lead = await body_of(request), {}, lead_of(request)
    if one_of(data, "status", catalog.STATUSES, None):
        fields["status"] = data["status"]
    if isinstance(data.get("note"), str):
        fields["note"] = data["note"][:4000]
    if not fields:
        raise BadInput("bad_request")
    db = request.app[DB]
    db.update_lead(lead["id"], **fields)
    for what, value in fields.items():
        db.log(request["user"]["id"], what, f"{lead['name']}: {value}", lead["search_id"], lead["id"])
    return web.json_response({})


@routes.post(r"/api/leads/{id:\d+}/view")
async def view_lead(request: web.Request) -> web.Response:
    db, lead = request.app[DB], lead_of(request)
    db.update_lead(lead["id"], viewed=now())
    db.log(request["user"]["id"], "view", lead["name"], lead["search_id"], lead["id"])
    return web.json_response({})


@routes.get("/api/viewed")
async def list_viewed(request: web.Request) -> web.Response:
    return web.json_response(request.app[DB].viewed(request["user"]["id"]))


@routes.get(r"/api/searches/{id:\d+}/export.{kind:xlsx|csv}")
async def export_search(request: web.Request) -> web.Response:
    search, kind = search_of(request), request.match_info["kind"]
    leads = request.app[DB].leads(search["id"])
    status = request.query.get("status")
    leads = [l for l in leads if (l["status"] == status if status in catalog.STATUSES else l["status"] != "dropped")]
    request.app[DB].log(request["user"]["id"], "export", f"{len(leads)} companies, {kind}", search["id"])
    lang = one_of(request.query, "lang", catalog.LANGUAGES, "en")
    p = search["params"]
    plain = unicodedata.normalize("NFKD", " ".join(p["what"] + [a["name"] or a.get("region", "") for a in p["areas"]])).encode("ascii", "ignore").decode()
    name = re.sub(r"[^a-z0-9]+", "-", plain.lower()).strip("-")[:60] or "companies"
    types = {"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "csv": "text/csv"}
    return web.Response(
        body=(export.to_xlsx if kind == "xlsx" else export.to_csv)(leads, lang), content_type=types[kind],
        headers={"Content-Disposition": f'attachment; filename="{quote(name)}.{kind}"'})


# ---- ideal customers (B2C)


def profile_of(request: web.Request) -> dict:
    profile = request.app[DB].profile(request["user"]["id"], int(request.match_info["id"]))
    if not profile:
        raise web.HTTPNotFound()
    return profile


def ai_key(request: web.Request, *actions: str, per_day: int = avatar.PER_DAY) -> str:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise BadInput("no_ai")
    if sum(request.app[DB].done_today(request["user"]["id"], a) for a in actions) >= per_day:
        raise BadInput("ai_limit")
    return key


@routes.get("/api/people")
async def list_profiles(request: web.Request) -> web.Response:
    return web.json_response(request.app[DB].profiles(request["user"]["id"]))


@routes.post("/api/people")
async def make_profile(request: web.Request) -> web.Response:
    app, user = request.app, request["user"]
    params = read_profile(await body_of(request), user["industry"])
    key = ai_key(request, "avatar")
    try:
        avatars, model = await avatar.imagine(app[HTTP], key, params)
    except AiBusy:
        raise BadInput("ai_busy")
    return web.json_response({"id": app[DB].add_profile(user["id"], params, avatars, model)}, status=201)


@routes.get(r"/api/people/{id:\d+}")
async def get_profile(request: web.Request) -> web.Response:
    return web.json_response(profile_of(request))


@routes.post(r"/api/people/{id:\d+}/advice")
async def get_advice(request: web.Request) -> web.Response:
    """Marketing advice for the business these customers belong to. Asking again replaces it."""
    app, profile, data = request.app, profile_of(request), await body_of(request)
    crowds = data.get("crowds") if isinstance(data.get("crowds"), list) else []
    crowds = [n if isinstance(n, int) and 0 < n < 10**9 else None for n in (*crowds, None, None, None)][:3]
    key = ai_key(request, "advice")
    try:
        said = await advice.think(app[HTTP], key, profile, one_of(data, "lang", catalog.LANGUAGES, "en"), crowds)
    except AiBusy:
        raise BadInput("ai_busy")
    app[DB].set_advice(request["user"]["id"], profile, said)
    return web.json_response(said)


@routes.delete(r"/api/people/{id:\d+}")
async def delete_profile(request: web.Request) -> web.Response:
    profile, db = profile_of(request), request.app[DB]
    db.delete_profile(profile["id"])
    db.log(request["user"]["id"], "delete", profile["what"])
    return web.json_response({})


# ---- one's own business


@routes.get("/api/firma")
async def get_company(request: web.Request) -> web.Response:
    """The figures of the user's own business; until there are some, those of the example."""
    found = finance.companies(request.app[DB], request["user"]["id"], request.app[CLIENT].example)
    return web.json_response({"dataset": finance.dataset(request.app[DB], found[0]) if found else None})


@routes.put("/api/firma")
async def put_company(request: web.Request) -> web.Response:
    try:
        new = finance.read(await body_of(request))
    except finance.BadData as exc:
        log.warning("Upload refused: %s", exc)
        raise BadInput("bad_request")
    uid, db = request["user"]["id"], request.app[DB]
    finance.save(db, uid, new)
    db.clear_chat(uid)
    db.log(uid, "upload")
    return await get_company(request)


@routes.delete("/api/firma")
async def forget_company(request: web.Request) -> web.Response:
    uid, db = request["user"]["id"], request.app[DB]
    finance.forget(db, uid)
    db.clear_chat(uid)
    db.log(uid, "delete", "Firma mea")
    return await get_company(request)


@routes.post("/api/assistant")
async def ask_assistant(request: web.Request) -> web.Response:
    app, uid, data = request.app, request["user"]["id"], await body_of(request)
    pace, db, lang = app[PACE], app[DB], one_of(data, "lang", catalog.LANGUAGES, "ro")
    report = data.get("report") is True
    question = None if report else guard.tidy(data["question"], assistant.LONGEST) if isinstance(data.get("question"), str) else ""
    if question == "":
        raise BadInput("bad_request")
    if pace.paused(uid):
        raise BadInput("chat_paused")
    if pace.too_fast(uid):
        raise BadInput("chat_fast")
    try:
        figures = guard.figures(data.get("figures"))
    except guard.NotFigures:
        raise BadInput("bad_request")
    key = ai_key(request, "chat", "chat_refused", per_day=assistant.PER_DAY)
    try:
        said = await assistant.reply(app[HTTP], key, question, figures, [] if report else db.chat(uid, assistant.HISTORY), lang)
    except AiBusy:
        raise BadInput("ai_busy")
    if said.kind == "attack":
        pace.misbehaved(uid)
    if said.refused:  # not remembered, so that it can't be built upon
        db.log(uid, "chat_refused", f"{said.kind} ({said.why}): {question or ''}"[:400])
    else:
        db.log(uid, "chat")
        if not report:
            db.add_chat(uid, question, said.text)
    return web.json_response({"text": said.text, "facts": said.facts, "chart": said.chart, "refused": said.refused})


@routes.delete("/api/assistant")
async def clear_assistant(request: web.Request) -> web.Response:
    request.app[DB].clear_chat(request["user"]["id"])
    return web.json_response({})


# ---- pages


@routes.get("/")
async def index(_: web.Request) -> web.FileResponse:
    return web.FileResponse(WEB / "index.html")


@routes.get("/firma{page:(/[a-z]*)?}")
async def firma(request: web.Request) -> web.FileResponse:
    if "firma" not in request.app[CLIENT].parts:
        raise web.HTTPNotFound()
    return web.FileResponse(WEB / "firma" / "index.html")


@routes.get("/brand/{what:logo|icon}")
async def brand_image(request: web.Request) -> web.FileResponse:
    return web.FileResponse(getattr(request.app[CLIENT], request.match_info["what"]))


@routes.get("/brand/brand.css")
async def brand_css(request: web.Request) -> web.Response:
    c = request.app[CLIENT]
    hidden = "".join(f"\n[data-mode={p}] {{ display: none !important; }}" for p in client.PARTS if p not in c.parts)
    return web.Response(text=f":root {{ --yellow: {c.color}; }}{hidden}\n", content_type="text/css")


# ---- start-up


def on_loop_error(loop: asyncio.AbstractEventLoop, context: dict) -> None:
    # Windows: a website hanging up first makes asyncio complain while closing the socket. Harmless.
    if isinstance(context.get("exception"), OSError) and "_call_connection_lost" in context.get("message", ""):
        return
    loop.default_exception_handler(context)


async def background(app: web.Application):
    asyncio.get_running_loop().set_exception_handler(on_loop_error)
    async with aiohttp.ClientSession() as session:
        app[HTTP] = session
        yield
        await app[RUNNER].close()
    app[DB].close()


def invite_code(path: Path) -> str:
    """What somebody from outside has to know to make an account; made up once, then kept."""
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8)), encoding="ascii")
    return path.read_text(encoding="ascii").strip().upper()


def make_app(whose: client.Client, data_dir: Path = ROOT / "data") -> web.Application:
    # utf-8-sig: Windows editors often save a BOM, which would corrupt the first key's name.
    load_dotenv(ROOT / ".env", encoding="utf-8-sig")
    key = os.getenv("GOOGLE_API_KEY")
    cfg = Config(places_api_key=os.getenv("PLACES_API_KEY") or key)
    if whose.database:
        os.environ["DB_NAME"] = whose.database
    app = web.Application(middlewares=[gate], client_max_size=12 * 1024**2)
    app[CLIENT] = whose
    app[PACE] = guard.Pace()
    app[CFG] = cfg
    app[DB] = Database()
    app[THROTTLE] = auth.Throttle()
    app[INVITE] = invite_code(data_dir / ("meghivo.txt" if whose.id == "demo" else f"meghivo_{whose.id}.txt"))
    app[REGIONS] = Regions(data_dir / "regions")
    app[USAGE] = UsageCounter(data_dir / "places_usage.json")
    app[RUNNER] = Runner(app[DB], cfg, app[USAGE], app[REGIONS])
    app.cleanup_ctx.append(background)
    app.add_routes(routes)
    app.router.add_static("/", WEB)
    return app
