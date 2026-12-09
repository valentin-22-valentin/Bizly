"""A company's accounting figures: from the SQL tables into the form the pages in firma/ work with, and back.

The tables follow the sheets of the accountant's Excel file (database/tabele.sql). What an uploaded file has beyond
their columns (other kinds of costs and payments) goes into the JSON columns alte_cheltuieli and alte_plati.
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from datetime import date
from decimal import Decimal

from .db import Database, now, to_json

# label in the Excel file, account, column
COSTS = [("Chirii", "612", "chirii_612"), ("Utilitati", "605", "utilitati_605"), ("Salarii", "641", "salarii_641"),
         ("Contributii", "6458", "contributii_6458"), ("Marketing", "623", "marketing_623"), ("Alte servicii", "628", "alte_servicii_628"),
         ("Amortizare", "6811", "amortizare_6811"), ("Comisioane", "627", "comisioane_627")]
PAYMENTS = [("Plati furnizori", "plati_furnizori"), ("Plati salarii nete", "plati_salarii_nete"),
            ("Plati taxe/contributii", "plati_taxe_contributii"), ("Alte plati + credit + banca", "alte_plati_credit_banca")]
SHEETS = ["info", "journal", "trial", "pnl", "cash", "balance"]
WARNINGS = ["missing_sheet", "derived_from_journal", "unbalanced_journal", "skipped_rows", "balance_mismatch", "unknown_sheet"]
TABLES = ["jurnal_contabil", "balanta_conturi", "cont_profit_pierdere", "cash_flow", "bilant_simplificat"]
MOST = {"journal": 20_000, "trial": 2_000, "pnl": 240, "cash": 240, "balance": 300, "notes": 40}


class BadData(ValueError):
    """What was uploaded can't be a company's figures."""


# ---- out of the database


def companies(db: Database, uid: int, example: bool) -> list[dict]:
    """The ones this user may see: their own first, then the example."""
    return db._run("SELECT id, user_id, denumire, moneda, perioada_start, perioada_sfarsit, detalii, sursa, importat, rezultat_import, creat "
                   "FROM dbo.companii WHERE user_id = ? OR (user_id IS NULL AND ? = 1) ORDER BY CASE WHEN user_id IS NULL THEN 1 ELSE 0 END, id DESC",
                   uid, int(example))


def dataset(db: Database, company: dict) -> dict:
    cid = company["id"]

    def rows(table: str, order: str) -> list[dict]:
        return db._run(f"SELECT * FROM dbo.{table} WHERE companie_id = ? ORDER BY {order}", cid)

    names = {r["cont"]: r["denumire"] for r in db._run("SELECT cont, denumire FROM dbo.plan_conturi")}
    journal, balances = rows("jurnal_contabil", "id"), rows("balanta_conturi", "cont")
    profit, cash, sheet = rows("cont_profit_pierdere", "luna"), rows("cash_flow", "luna"), rows("bilant_simplificat", "ordine")
    pnl, flow = [], []
    for r in profit:
        costs = {label: float(r[col]) for label, _, col in COSTS} | json.loads(r["alte_cheltuieli"] or "{}")
        pnl.append({"month": r["luna"], "revenue": float(r["venituri_707"]), "cogs": float(r["cost_marfuri_607"]),
                    "grossMargin": float(r["marja_bruta"]), "expenses": costs, "result": float(r["rezultat_operational"])})
    for r in cash:
        out = {label: float(r[col]) for label, col in PAYMENTS} | json.loads(r["alte_plati"] or "{}")
        flow.append({"month": r["luna"], "inflows": float(r["incasari_clienti"]), "outflows": out,
                     "net": float(r["flux_net"]), "closing": float(r["numerar_final"])})
    cost_names, payment_names = _used(pnl, "expenses"), _used(flow, "outflows")
    about = json.loads(company["detalii"] or "{}")
    info = json.loads(company["rezultat_import"] or "{}")
    start, end = company["perioada_start"], company["perioada_sfarsit"]
    period = about.get("Perioada", "").rstrip(".") or (f"{start:%d.%m.%Y} - {end:%d.%m.%Y}" if start and end else None)
    has = {"info": about, "journal": journal, "trial": balances, "pnl": pnl, "cash": flow, "balance": sheet}
    return {
        "example": company["user_id"] is None, "companyId": cid,
        "fileName": company["sursa"] or "SQL Server", "importedAt": (company["importat"] or company["creat"]).isoformat(),
        "company": company["denumire"], "period": period, "currency": company["moneda"],
        "notes": [{"field": k, "text": v} for k, v in about.items()],
        "journal": [{"note": str(r["nr_nota"]), "date": r["data"].isoformat(), "docType": r["tip_document"], "description": r["explicatie"],
                     "partner": r["partener"], "account": r["cont"], "amount": float(r["suma"]), "side": r["tip_rulaj"][0]} for r in journal],
        "trial": [{"account": r["cont"], "name": names.get(r["cont"], ""), "debitTurnover": float(r["rulaj_debitor"]),
                   "creditTurnover": float(r["rulaj_creditor"]), "debitBalance": float(r["sold_final_debitor"]),
                   "creditBalance": float(r["sold_final_creditor"])} for r in balances],
        "pnl": pnl, "expenseLabels": cost_names,
        "expenseAccounts": {label: account for label, account, _ in COSTS if label in cost_names},
        "cash": flow, "outflowLabels": payment_names,
        "balance": [{"label": r["pozitie"], "value": float(r["valoare"])} for r in sheet],
        "found": {k: info.get("found", {}).get(k) or ("sheet" if has[k] else "none") for k in SHEETS},
        "warnings": info.get("warnings", [])}


def _used(months: list[dict], key: str) -> list[str]:
    """The kinds of costs that occur at all; the others are left out of the months."""
    names = list(dict.fromkeys(name for m in months for name in m[key]))
    used = [n for n in names if any(m[key].get(n) for m in months)]
    for m in months:
        m[key] = {n: m[key].get(n, 0.0) for n in used}
    return used


# ---- what was uploaded


def _text(value: object, most: int, empty_ok: bool = True) -> str:
    out = "" if value is None else str(value) if isinstance(value, (str, int, float)) else None
    if out is None:
        raise BadData("text")
    out = " ".join("".join(c if c.isprintable() else " " for c in unicodedata.normalize("NFC", out)).split())[:most].strip()
    if not out and not empty_ok:
        raise BadData("text")
    return out


def _money(value: object) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or abs(value) > 1e14:
        raise BadData("number")
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _month(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"(19|20)\d\d-(0[1-9]|1[0-2])", value):
        raise BadData("month")
    return value


def _account(value: object) -> str:
    return _text(value, 10, empty_ok=False)


def _rows(data: dict, key: str) -> list[dict]:
    rows = data.get(key) or []
    if not isinstance(rows, list) or len(rows) > MOST[key] or not all(isinstance(r, dict) for r in rows):
        raise BadData(key)
    return rows


def _amounts(value: object) -> dict[str, Decimal]:
    if not isinstance(value, dict) or len(value) > 60:
        raise BadData("amounts")
    return {_text(k, 80, empty_ok=False): _money(v) for k, v in value.items()}


def _plain(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFD", label).encode("ascii", "ignore").decode().lower()).strip()


def _sort_in(amounts: dict[str, Decimal], columns: dict[str, str]) -> tuple[dict[str, Decimal], str | None]:
    """The amounts that have a column of their own, and the rest as JSON. columns: plain label -> column"""
    own, rest = dict.fromkeys(columns.values(), Decimal(0)), {}
    for label, amount in amounts.items():
        if column := columns.get(_plain(label)):
            own[column] += amount
        else:
            rest[label] = float(amount)
    return own, to_json(rest) if rest else None


def read(data: dict) -> dict:
    """Checks what the page made of somebody's Excel file. Gives the rows for the tables."""
    cost_columns = {_plain(label): col for label, _, col in COSTS}
    pay_columns = {_plain(label): col for label, col in PAYMENTS}
    accounts: dict[str, str] = {}
    journal = []
    for i, r in enumerate(_rows(data, "journal"), 1):
        try:
            day = date.fromisoformat(r.get("date", ""))
        except (TypeError, ValueError):
            raise BadData("date")
        account, note = _account(r.get("account")), _text(r.get("note"), 20)
        accounts.setdefault(account, "")
        if r.get("side") not in ("D", "C"):
            raise BadData("side")
        journal.append({"nr_nota": int(note) if re.fullmatch(r"\d{1,9}", note) else i, "data": day, "tip_document": _text(r.get("docType"), 50),
                        "explicatie": _text(r.get("description"), 250), "partener": _text(r.get("partner"), 150) or None, "cont": account,
                        "suma": _money(r.get("amount")), "tip_rulaj": "Debit" if r["side"] == "D" else "Credit"})
    profit: dict[str, dict] = {}
    for r in _rows(data, "pnl"):
        own, rest = _sort_in(_amounts(r.get("expenses")), cost_columns)
        month = _month(r.get("month"))
        profit[month] = {"luna": month, "venituri_707": _money(r.get("revenue")), "cost_marfuri_607": _money(r.get("cogs")),
                         "marja_bruta": _money(r.get("grossMargin")), **own, "rezultat_operational": _money(r.get("result")), "alte_cheltuieli": rest}
    cash: dict[str, dict] = {}
    for r in _rows(data, "cash"):
        own, rest = _sort_in(_amounts(r.get("outflows")), pay_columns)
        month = _month(r.get("month"))
        cash[month] = {"luna": month, "incasari_clienti": _money(r.get("inflows")), **own, "flux_net": _money(r.get("net")),
                       "numerar_final": _money(r.get("closing")), "alte_plati": rest}
    months = sorted({*profit, *cash, *(f"{r['data']:%Y-%m}" for r in journal)})
    if not months:
        raise BadData("empty")
    year = int(months[-1][:4])
    balances: dict[str, dict] = {}
    for r in _rows(data, "trial"):
        account = _account(r.get("account"))
        accounts[account] = _text(r.get("name"), 200)
        row = balances.setdefault(account, {"an": year, "cont": account, **dict.fromkeys(
            ("rulaj_debitor", "rulaj_creditor", "sold_final_debitor", "sold_final_creditor"), Decimal(0))})
        for col, key in (("rulaj_debitor", "debitTurnover"), ("rulaj_creditor", "creditTurnover"),
                         ("sold_final_debitor", "debitBalance"), ("sold_final_creditor", "creditBalance")):
            row[col] += _money(r.get(key))
    sheet = [{"an": year, "ordine": i, "pozitie": _text(r.get("label"), 150, empty_ok=False), "valoare": _money(r.get("value"))}
             for i, r in enumerate(_rows(data, "balance"), 1)]
    about = {_text(r.get("field"), 60, empty_ok=False): _text(r.get("text"), 600) for r in _rows(data, "notes")}
    if period := _text(data.get("period"), 80):
        about.setdefault("Perioada", period)
    found = data.get("found") if isinstance(data.get("found"), dict) else {}
    warnings = data.get("warnings") if isinstance(data.get("warnings"), list) else []
    return {
        "company": {"denumire": _text(data.get("company"), 200) or "Firma mea", "moneda": _text(data.get("currency"), 3).upper() if re.fullmatch(
                        r"[A-Za-z]{3}", str(data.get("currency"))) else "RON",
                    "perioada_start": date(int(months[0][:4]), int(months[0][5:]), 1), "perioada_sfarsit": _month_end(months[-1]),
                    "detalii": to_json(about), "sursa": _text(data.get("fileName"), 200) or "Excel", "importat": now(),
                    "rezultat_import": to_json({
                        "found": {k: found[k] for k in SHEETS if found.get(k) in ("sheet", "journal", "none")},
                        "warnings": [{"code": w["code"], "sheet": _text(w.get("sheet"), 60), "count": w["count"] if isinstance(w.get("count"), int) else 0}
                                     for w in warnings[:20] if isinstance(w, dict) and w.get("code") in WARNINGS]})},
        "accounts": accounts,
        "tables": {"jurnal_contabil": journal, "balanta_conturi": list(balances.values()), "cont_profit_pierdere": list(profit.values()),
                   "cash_flow": list(cash.values()), "bilant_simplificat": sheet}}


def _month_end(month: str) -> date:
    y, m = int(month[:4]), int(month[5:])
    return date.fromordinal(date(y + m // 12, m % 12 + 1, 1).toordinal() - 1)


# ---- into the database


def save(db: Database, uid: int, new: dict) -> None:
    """Puts it in the place of the company this user had."""
    with db.transaction() as cur:
        cur.execute("DELETE FROM dbo.companii WHERE user_id = ?", uid)
        c = new["company"]
        cid = cur.execute(f"INSERT INTO dbo.companii (user_id, {', '.join(c)}) OUTPUT INSERTED.id VALUES (?{',?' * len(c)})",
                          uid, *c.values()).fetchone()[0]
        for account, name in new["accounts"].items():
            cur.execute("INSERT INTO dbo.plan_conturi (cont, denumire) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = ?)",
                        account, name or f"Cont {account}", account)
        cur.fast_executemany = True
        for table in TABLES:
            if rows := new["tables"][table]:
                cols = list(rows[0])
                cur.executemany(f"INSERT INTO dbo.{table} (companie_id, {', '.join(cols)}) VALUES (?{',?' * len(cols)})",
                                [(cid, *r.values()) for r in rows])


def forget(db: Database, uid: int) -> None:
    db._run("DELETE FROM dbo.companii WHERE user_id = ?", uid)
