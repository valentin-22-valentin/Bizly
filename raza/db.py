"""SQL Server storage: accounts, searches, companies found, and what everybody did.

One connection, used from the event-loop thread only. Every question about searches and companies
names the user it is asked for, so nobody can get at somebody else's.
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

import pyodbc

TABLES = Path(__file__).resolve().parent.parent / "database" / "tabele.sql"

SEARCH = "s.id, s.user_id, s.params, s.status, s.stats, s.message, s.created, s.finished"
OWN_LEAD = "FROM dbo.leads l JOIN dbo.searches s ON s.id = l.search_id WHERE l.id = ? AND s.user_id = ?"


class DatabaseDown(Exception):
    """SQL Server can't be reached."""


def connection_string(database: str | None = None) -> str:
    drivers = [d for d in pyodbc.drivers() if d.startswith("ODBC Driver") and d.endswith("for SQL Server")]
    if not drivers:
        raise DatabaseDown("no 'ODBC Driver for SQL Server' is installed")
    newest = max(drivers, key=lambda d: int(d.split()[2]))
    return (f"DRIVER={{{newest}}};SERVER={os.getenv('DB_SERVER', 'localhost')};DATABASE={database or os.getenv('DB_NAME', 'Hackathon')};"
            "Trusted_Connection=yes;TrustServerCertificate=yes")


def now() -> datetime:
    return datetime.now().replace(microsecond=0)


def to_json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


class Database:
    def __init__(self) -> None:
        self._cnx: pyodbc.Connection | None = None
        self._create()
        for batch in re.split(r"^GO\s*$", TABLES.read_text(encoding="utf-8-sig"), flags=re.M):
            if batch.strip():
                self._run(batch)
        self._run("DELETE FROM dbo.sessions WHERE expires < ?", now())
        # Anything still "running" was cut off when the program was closed.
        self._run("UPDATE dbo.searches SET status='stopped', message='interrupted', finished=? "
                  "WHERE status IN ('queued','running')", now())

    def _create(self) -> None:
        """A new client's database doesn't exist yet when the program is started for the first time."""
        name = os.getenv("DB_NAME", "Hackathon")
        try:
            cnx = pyodbc.connect(connection_string("master"), autocommit=True, timeout=5)
        except pyodbc.Error:
            return  # not allowed to look: then it has to be there
        try:
            if re.fullmatch(r"\w+", name) and not cnx.execute("SELECT DB_ID(?)", name).fetchone()[0]:
                cnx.execute(f"CREATE DATABASE [{name}]")
        finally:
            cnx.close()

    @contextmanager
    def transaction(self) -> Iterator[pyodbc.Cursor]:
        """All of it or nothing."""
        self._run("SELECT 1 AS alive")  # connects again if need be
        cnx = self._cnx
        cnx.autocommit = False
        try:
            yield cnx.cursor()
            cnx.commit()
        except BaseException:
            cnx.rollback()
            raise
        finally:
            cnx.autocommit = True

    def close(self) -> None:
        if self._cnx:
            self._cnx.close()
            self._cnx = None

    def _run(self, sql: str, *params: object) -> list[dict] | int:
        """Rows for a query, else how many rows were changed. Connects again if SQL Server was restarted."""
        for attempt in (1, 2):
            try:
                if not self._cnx:
                    self._cnx = pyodbc.connect(connection_string(), autocommit=True, timeout=5)
                    self._cnx.timeout = 15
                cur = self._cnx.execute(sql, *params)
                if not cur.description:
                    return cur.rowcount
                names = [c[0] for c in cur.description]
                return [dict(zip(names, row)) for row in cur.fetchall()]
            except pyodbc.Error as exc:
                connecting, state = self._cnx is None, str(exc.args[0])
                if not connecting and not state.startswith(("08", "HYT")):
                    raise
                self._cnx = None
                if connecting or attempt == 2 or state.startswith("HYT"):
                    raise DatabaseDown(str(exc)) from exc
        raise AssertionError

    def _one(self, sql: str, *params: object) -> dict | None:
        rows = self._run(sql, *params)
        return rows[0] if rows else None

    # ---- accounts

    def create_user(self, username: str, password_hash: str, lang: str, mode: str = "b2b", industry: str | None = None) -> int | None:
        """None: somebody already has this name."""
        try:
            return self._one("INSERT INTO dbo.users (username, password_hash, lang, mode, industry, created) OUTPUT INSERTED.id "
                             "VALUES (?,?,?,?,?,?)", username, password_hash, lang, mode, industry, now())["id"]
        except pyodbc.IntegrityError:
            return None

    def user_named(self, username: str) -> dict | None:
        return self._one("SELECT id, password_hash FROM dbo.users WHERE username=?", username)

    def update_user(self, uid: int, **fields: str) -> None:
        sets = ", ".join(f"{k}=?" for k in fields)  # keys come from the server code, never the client
        self._run(f"UPDATE dbo.users SET {sets} WHERE id=?", *fields.values(), uid)

    def start_session(self, uid: int, token_hash: str, days: int) -> None:
        self._run("INSERT INTO dbo.sessions (token_hash, user_id, created, expires) VALUES (?,?,?,?)",
                  token_hash, uid, now(), now() + timedelta(days=days))
        self._run("UPDATE dbo.users SET last_login=? WHERE id=?", now(), uid)

    def session_user(self, token_hash: str) -> dict | None:
        return self._one("SELECT u.id, u.username, u.lang, u.mode, u.industry, u.form, u.people_form FROM dbo.sessions x JOIN dbo.users u ON u.id = x.user_id "
                         "WHERE x.token_hash=? AND x.expires > ?", token_hash, now())

    def end_session(self, token_hash: str) -> None:
        self._run("DELETE FROM dbo.sessions WHERE token_hash=?", token_hash)

    def log(self, uid: int, action: str, detail: str = "", search: int | None = None, lead: int | None = None) -> None:
        self._run("INSERT INTO dbo.activity (user_id, action, detail, search_id, lead_id, at) VALUES (?,?,?,?,?,?)",
                  uid, action, detail[:1000], search, lead, now())

    # ---- ideal customers (B2C)

    def add_profile(self, uid: int, params: dict, avatars: list[dict], model: str) -> int:
        place = ", ".join(a["name"] or a["country"] for a in params["areas"])[:700]
        names = ", ".join(f"{a['name']} ({a['age']})" for a in avatars)
        pid = self._one("INSERT INTO dbo.customer_profiles (user_id, what, place, customers, params, avatars, model, created) "
                        "OUTPUT INSERTED.id VALUES (?,?,?,?,?,?,?,?)",
                        uid, params["what"], place, names, to_json(params), to_json(avatars), model[:60], now())["id"]
        self.log(uid, "avatar", f"{params['what']}: {names}")
        return pid

    def profiles(self, uid: int) -> list[dict]:
        rows = self._run("SELECT id, params, customers, created FROM dbo.customer_profiles WHERE user_id=? ORDER BY id DESC", uid)
        return [{**r, "params": json.loads(r["params"]), "created": r["created"].isoformat()} for r in rows]

    def profile(self, uid: int, pid: int) -> dict | None:
        row = self._one("SELECT id, what, params, avatars, advice, created FROM dbo.customer_profiles WHERE id=? AND user_id=?", pid, uid)
        return row and {**row, "params": json.loads(row["params"]), "avatars": json.loads(row["avatars"]),
                        "advice": json.loads(row["advice"] or "null"), "created": row["created"].isoformat()}

    def set_advice(self, uid: int, profile: dict, advice: dict) -> None:
        self._run("UPDATE dbo.customer_profiles SET advice=? WHERE id=?", to_json(advice), profile["id"])
        self.log(uid, "advice", profile["what"])

    def done_today(self, uid: int, action: str) -> int:
        """How often, deleted ones too."""
        return self._one("SELECT COUNT(*) AS n FROM dbo.activity WHERE user_id=? AND action=? AND at >= CAST(GETDATE() AS DATE)", uid, action)["n"]

    def delete_profile(self, pid: int) -> None:
        self._run("DELETE FROM dbo.customer_profiles WHERE id=?", pid)

    # ---- the assistant

    def chat(self, uid: int, last: int) -> list[dict]:
        rows = self._run("SELECT TOP (?) role, content FROM dbo.chat_messages WHERE user_id=? ORDER BY id DESC", last, uid)
        return rows[::-1]

    def add_chat(self, uid: int, question: str, answer: str) -> None:
        for role, content in (("user", question), ("assistant", answer)):
            self._run("INSERT INTO dbo.chat_messages (user_id, role, content, created) VALUES (?,?,?,?)", uid, role, content, now())

    def clear_chat(self, uid: int) -> None:
        self._run("DELETE FROM dbo.chat_messages WHERE user_id=?", uid)

    # ---- searches

    def create_search(self, uid: int, params: dict) -> int:
        what = ", ".join(params["what"])[:700]
        place = ", ".join(a["name"] or a["country"] for a in params["areas"])[:700]
        sid = self._one("INSERT INTO dbo.searches (user_id, what, place, params, status, created) OUTPUT INSERTED.id "
                        "VALUES (?,?,?,?,'queued',?)", uid, what, place, to_json(params), now())["id"]
        self.log(uid, "search", f"{what}: {place}", sid)
        return sid

    def set_status(self, sid: int, status: str, message: str = "") -> None:
        finished = now() if status in ("done", "stopped", "error") else None
        self._run("UPDATE dbo.searches SET status=?, message=?, finished=? WHERE id=?", status, message, finished, sid)

    def set_stats(self, sid: int, stats: dict) -> None:
        self._run("UPDATE dbo.searches SET stats=? WHERE id=?", to_json(stats), sid)

    def searches(self, uid: int) -> list[dict]:
        rows = self._run(
            f"SELECT {SEARCH}, n.leads, n.contacted, n.liked FROM dbo.searches s OUTER APPLY ("
            "SELECT COUNT(*) AS leads, COUNT(CASE WHEN l.status='contacted' THEN 1 END) AS contacted, "
            "COUNT(CASE WHEN l.status='liked' THEN 1 END) AS liked FROM dbo.leads l WHERE l.search_id = s.id) n "
            "WHERE s.user_id=? ORDER BY s.id DESC", uid)
        return [self._search(r) for r in rows]

    def search(self, sid: int) -> dict | None:
        row = self._one(f"SELECT {SEARCH} FROM dbo.searches s WHERE s.id=?", sid)
        return self._search(row) if row else None

    def delete_search(self, sid: int) -> None:
        self._run("DELETE FROM dbo.searches WHERE id=?", sid)

    @staticmethod
    def _search(row: dict) -> dict:
        return {**row, "params": json.loads(row["params"]), "stats": json.loads(row["stats"]),
                "created": row["created"].isoformat(), "finished": row["finished"] and row["finished"].isoformat()}

    # ---- companies

    def add_lead(self, sid: int, place_id: str, data: dict) -> None:
        self._run("INSERT INTO dbo.leads (search_id, place_id, data, created) SELECT ?,?,?,? "
                  "WHERE NOT EXISTS (SELECT 1 FROM dbo.leads WHERE search_id=? AND place_id=?)",
                  sid, place_id, to_json(data), now(), sid, place_id)

    def leads(self, sid: int, after: int = 0) -> list[dict]:
        rows = self._run("SELECT id, data, status, note, viewed FROM dbo.leads WHERE search_id=? AND id>? ORDER BY id", sid, after)
        return [{**json.loads(r["data"]), "id": r["id"], "status": r["status"], "note": r["note"], "viewed": r["viewed"] is not None}
                for r in rows]

    def lead(self, uid: int, lead_id: int) -> dict | None:
        """One company, if this user was the one who found it."""
        return self._one(f"SELECT l.id, l.search_id, l.name {OWN_LEAD}", lead_id, uid)

    def update_lead(self, lead_id: int, **fields: object) -> None:
        sets = ", ".join(f"{k}=?" for k in fields)  # keys come from the server code, never the client
        self._run(f"UPDATE dbo.leads SET {sets} WHERE id=?", *fields.values(), lead_id)

    def viewed(self, uid: int, most: int = 12) -> list[dict]:
        """The companies this user looked at last."""
        rows = self._run(
            "SELECT TOP (?) l.id, l.search_id, l.name, l.status, l.viewed, JSON_VALUE(l.data, '$.phone') AS phone "
            "FROM dbo.leads l JOIN dbo.searches s ON s.id = l.search_id "
            "WHERE s.user_id=? AND l.viewed IS NOT NULL ORDER BY l.viewed DESC, l.id DESC", most, uid)
        return [{**r, "viewed": r["viewed"].isoformat()} for r in rows]

    def known_places(self, uid: int) -> set[str]:
        rows = self._run("SELECT DISTINCT l.place_id FROM dbo.leads l JOIN dbo.searches s ON s.id = l.search_id WHERE s.user_id=?", uid)
        return {r["place_id"] for r in rows}
