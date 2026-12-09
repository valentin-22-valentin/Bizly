"""Runs searches in the background."""

from __future__ import annotations

import asyncio
import logging
from collections import Counter, deque
from dataclasses import dataclass

import aiohttp

from . import catalog
from .area import Circle, Rect, Region, RegionError, Regions
from .db import Database
from .engine import (
    SKIP_DOMAINS, Config, EmailFinder, HttpClient, UsageCounter, domain_matches, host_key, normalize_url,
)
from .places import PlacesClient, PlacesError
from .website import SiteReader

log = logging.getLogger("raza")

PAGES_PER_QUERY = 3  # Google never returns more than 60 places for one query


@dataclass
class Job:
    """One query in one rectangle; goes back to the queue after every page."""

    query: str
    area: Circle | Region
    rect: Rect
    depth: int = 0
    token: str | None = None
    pages: int = 0
    results: int = 0


class Runner:
    """Every user's searches run one after the other; nobody waits for somebody else's."""

    def __init__(self, db: Database, cfg: Config, usage: UsageCounter, regions: Regions) -> None:
        self._db, self._cfg, self._usage, self._regions = db, cfg, usage, regions
        self._queues: dict[int, deque[int]] = {}
        self._workers: dict[int, asyncio.Task] = {}
        self._running: dict[int, asyncio.Task] = {}
        self._live: dict[int, dict] = {}

    def submit(self, uid: int, sid: int) -> None:
        self._queues.setdefault(uid, deque()).append(sid)
        if uid not in self._workers:
            self._workers[uid] = asyncio.create_task(self._work(uid))

    def live_stats(self, sid: int) -> dict | None:
        return self._live.get(sid)

    def stop(self, sid: int) -> None:
        if sid in self._running:
            self._running[sid].cancel()
        else:
            search = self._db.search(sid)
            if search and search["status"] == "queued":
                self._db.set_status(sid, "stopped", "user")

    async def wait_stopped(self, sid: int) -> None:
        if sid in self._running:
            await asyncio.wait([self._running[sid]], timeout=10)

    async def close(self) -> None:
        workers = list(self._workers.values())
        for w in workers:
            w.cancel()
        await asyncio.gather(*workers, return_exceptions=True)

    async def _work(self, uid: int) -> None:
        queue = self._queues[uid]
        try:
            while queue:
                try:
                    await self._run(queue.popleft())
                except Exception:  # the database is gone; the next search may find it again
                    log.exception("A search could not be run")
        finally:
            self._workers.pop(uid, None)

    async def _run(self, sid: int) -> None:
        search = self._db.search(sid)
        if not search or search["status"] != "queued":
            return
        run = SearchRun(self._db, self._cfg, self._usage, self._regions, search)
        self._live[sid] = run.stats
        self._running[sid] = task = asyncio.create_task(run.execute())
        try:
            await asyncio.wait([task])
        except asyncio.CancelledError:  # the program is closing
            task.cancel()
            await asyncio.wait([task], timeout=5)
            raise
        finally:
            del self._running[sid], self._live[sid]
            if task.cancelled():  # stopped before it got going
                self._db.set_status(sid, "stopped", "user")
            self._db.set_stats(sid, {**run.stats, "now": [], "rect": None})


class SearchRun:
    def __init__(self, db: Database, cfg: Config, usage: UsageCounter, regions: Regions, search: dict) -> None:
        self._db, self._cfg, self._usage, self._regions = db, cfg, usage, regions
        self._sid, self._p = search["id"], search["params"]
        self._found = 0
        self._seen_places: set[str] = set()
        self._seen_hosts: set[str] = set()
        self._known = db.known_places(search["user_id"]) if self._p["only_new"] else set()
        self._skipped: Counter[str] = Counter()
        self._in_hand: dict[asyncio.Task, str] = {}
        # rect: where Google is being asked right now, shown on the map as [west, south, east, north]
        self.stats: dict = {"seen": 0, "checked": 0, "found": 0, "requests": 0, "skipped": {}, "now": [], "rect": None}

    async def execute(self) -> None:
        self._db.set_status(self._sid, "running")
        status, message = "done", ""
        try:
            message = await self._search()
        except asyncio.CancelledError:
            status, message = "stopped", "user"
        except PlacesError as exc:
            status, message = "error", str(exc)
        except RegionError:
            log.exception("Search %s: no border", self._sid)
            status, message = "error", "border"
        except Exception as exc:
            log.exception("Search %s failed", self._sid)
            status, message = "error", f"crash|{exc}"
        finally:
            for task in self._in_hand:
                task.cancel()
            await asyncio.gather(*self._in_hand, return_exceptions=True)
        self._db.set_status(self._sid, status, message)

    def _refresh(self) -> None:
        self.stats.update(found=self._found, skipped=dict(self._skipped), now=list(self._in_hand.values())[:3])

    def _skip(self, why: str) -> None:
        self._skipped[why] += 1
        self._refresh()

    async def _search(self) -> str:
        """Returns why it ended: target / exhausted / cap."""
        p, cfg, target = self._p, self._cfg, self._p["target"]
        timeout = aiohttp.ClientTimeout(total=cfg.request_timeout, connect=10)
        async with (
            aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=32, limit_per_host=2), timeout=timeout) as web,
            aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=8), timeout=timeout) as api,
        ):
            http = HttpClient(web, cfg)
            self._reader = SiteReader(http, EmailFinder(http, cfg))
            self._slots = asyncio.Semaphore(cfg.concurrency)
            places = PlacesClient(api, cfg.places_api_key or "", self._usage, cfg.places_budget)

            areas = [Region(a, await self._regions.get(api, a["region"])) if a.get("region") else Circle(a)
                     for a in p["areas"]]
            jobs = deque(Job(catalog.search_term(what, area.country), area, area.rect)
                         for what in p["what"] for area in areas)
            first_round = len(jobs)  # every kind gets looked for in every place at least once
            cap = max(catalog.TARGETS[target], first_round)

            end = "exhausted"
            while jobs:
                if first_round <= 0:
                    # Don't pay for more companies while those in hand may be enough.
                    while self._found < target and self._found + len(self._in_hand) >= target:
                        await self._wait_for_one()
                    if self._found >= target:
                        end = "target"
                        break
                if places.requests >= cap:
                    end = "cap"
                    break
                first_round -= 1
                await self._one_page(places, jobs)
            self.stats["rect"] = None
            # Finish everyone already started, even past the target: they are paid for, and those with
            # a website to read would otherwise always lose to those without one.
            while self._in_hand:
                await self._wait_for_one()
            return "target" if self._found >= target else end

    async def _one_page(self, places: PlacesClient, jobs: deque[Job]) -> None:
        job = jobs.popleft()
        r = job.rect
        self.stats["rect"] = [r.west, r.south, r.east, r.north]
        try:
            found, token = await places.page(job.query, r, job.area.country, self._p["lang"], job.token)
        except PlacesError as exc:
            if job.token and str(exc).startswith("google_refused"):
                return  # the next-page token has expired
            raise
        self.stats["requests"] = places.requests
        for place in found:
            self._consider(place, job.area)
        job.pages += 1
        job.results += len(found)
        if token and job.pages < PAGES_PER_QUERY:
            job.token = token
            jobs.append(job)
        elif job.results >= 60 and job.depth < job.area.max_splits:
            # A full list means Google held some back: look again in smaller squares.
            jobs.extend(Job(job.query, job.area, q, job.depth + 1) for q in r.quarters() if job.area.touches(q))

    async def _wait_for_one(self) -> None:
        await asyncio.wait(list(self._in_hand), return_when=asyncio.FIRST_COMPLETED)

    def _consider(self, place: dict, area: Circle | Region) -> None:
        """Cheap checks on what Google told us; companies that pass get their website read."""
        p, pid = self._p, place.get("id")
        if not pid or pid in self._seen_places:
            return
        loc = place.get("location") or {}
        if not area.contains(loc.get("latitude", 0), loc.get("longitude", 0)):
            return self._skip("outside")  # not "seen": it may lie in another of the places searched
        self._seen_places.add(pid)
        self.stats["seen"] += 1

        name = (place.get("displayName") or {}).get("text") or ""
        if place.get("businessStatus", "OPERATIONAL") != "OPERATIONAL":
            return self._skip("closed")
        if pid in self._known:
            return self._skip("known")
        if any(word.lower() in name.lower() for word in p["exclude"]):
            return self._skip("excluded")

        count, rating = place.get("userRatingCount") or 0, place.get("rating")
        low, high = catalog.SIZES[p["size"]]
        if count < low or (high is not None and count >= high):
            return self._skip("size")
        if p["rating"] == "high" and not (rating and rating >= 4.0):
            return self._skip("rating")
        if p["need_phone"] and not place.get("internationalPhoneNumber") and not place.get("nationalPhoneNumber"):
            return self._skip("no_phone")

        url = normalize_url(place.get("websiteUri") or "")
        host = host_key(url) if url else ""
        social_only = bool(host) and any(domain_matches(host, d) for d in SKIP_DOMAINS)
        has_site = bool(url) and not social_only
        if has_site:
            if host in self._seen_hosts:
                return self._skip("chain")
            self._seen_hosts.add(host)
        elif p["need_site"]:
            return self._skip("no_site")
        elif p["need_email"]:
            return self._skip("no_email")  # emails are only ever found on the website

        task = asyncio.create_task(self._check(place, name, url if has_site else None, social_only))
        self._in_hand[task] = name
        task.add_done_callback(self._checked)
        self._refresh()

    def _checked(self, task: asyncio.Task) -> None:
        self._in_hand.pop(task, None)
        if not task.cancelled():
            self.stats["checked"] += 1
            if task.exception():
                log.error("Checking a company failed", exc_info=task.exception())
                self._skipped["error"] += 1
        self._refresh()

    async def _check(self, place: dict, name: str, url: str | None, social_only: bool) -> None:
        site = None
        if url:
            async with self._slots:
                site = await self._reader.read(url)
        if self._p["need_email"] and not (site and site.emails):
            return self._skip("no_email" if site else "unreachable")

        loc = place.get("location") or {}
        self._db.add_lead(self._sid, place["id"], {
            "name": name,
            "type": (place.get("primaryTypeDisplayName") or {}).get("text", ""),
            "about": site.about if site else "",
            "address": place.get("formattedAddress", ""),
            "lat": loc.get("latitude"), "lng": loc.get("longitude"),
            "phone": place.get("nationalPhoneNumber") or place.get("internationalPhoneNumber") or "",
            "phone_intl": place.get("internationalPhoneNumber") or place.get("nationalPhoneNumber") or "",
            "website": site.url if site else (place.get("websiteUri") or ""),
            "site_seen": site is not None, "social_only": social_only,
            "emails": site.emails if site else [],
            "social": site.social if site else {},
            "maps": place.get("googleMapsUri", ""),
            "rating": place.get("rating"), "reviews": place.get("userRatingCount") or 0,
        })
        self._found += 1
        self._refresh()
