"""Loads an Excel file laid out like date_demo_imm_ai_managerial.xlsx into the database.

    .venv\\Scripts\\python database\\import_excel.py file.xlsx                demo company, everybody sees it
    .venv\\Scripts\\python database\\import_excel.py file.xlsx --user ana     only ana sees it
    .venv\\Scripts\\python database\\import_excel.py file.xlsx --sql out.sql  one SQL file with the tables and the data

If the company is already there, its data is replaced; its id stays the same.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

import openpyxl
import pyodbc
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from raza.db import TABLES, connection_string  # noqa: E402

# sheet -> Excel heading -> column
JOURNAL = {"Nr. nota": "nr_nota", "Data": "data", "Tip document": "tip_document", "Explicatie": "explicatie",
           "Partener (fictiv)": "partener", "Cont": "cont", "Suma (RON)": "suma", "Tip rulaj": "tip_rulaj"}
BALANCE = {"Cont": "cont", "Denumire": "denumire", "Rulaj debitor": "rulaj_debitor", "Rulaj creditor": "rulaj_creditor",
           "Sold final debitor": "sold_final_debitor", "Sold final creditor": "sold_final_creditor"}
PROFIT = {"Luna": "luna", "Venituri 707": "venituri_707", "Cost marfuri 607": "cost_marfuri_607", "Marja bruta": "marja_bruta",
          "Chirii 612": "chirii_612", "Utilitati 605": "utilitati_605", "Salarii 641": "salarii_641",
          "Contributii 6458": "contributii_6458", "Marketing 623": "marketing_623", "Alte servicii 628": "alte_servicii_628",
          "Amortizare 6811": "amortizare_6811", "Comisioane 627": "comisioane_627",
          "Rezultat operational simplificat": "rezultat_operational"}
CASH = {"Luna": "luna", "Incasari clienti": "incasari_clienti", "Plati furnizori": "plati_furnizori",
        "Plati salarii nete": "plati_salarii_nete", "Plati taxe/contributii": "plati_taxe_contributii",
        "Alte plati + credit + banca": "alte_plati_credit_banca", "Flux net estimativ": "flux_net",
        "Numerar estimativ final": "numerar_final"}
SHEET = {"Pozitie bilantiera": "pozitie", "Valoare (RON)": "valoare"}
TEXT = {"tip_document", "explicatie", "partener", "cont", "tip_rulaj", "denumire", "luna", "pozitie"}


def value(column: str, raw: object) -> object:
    if raw is None:
        return None
    if column == "luna" and isinstance(raw, datetime):
        return raw.strftime("%Y-%m")
    if column in TEXT:
        return str(raw).strip()
    if column == "data":
        return raw.date() if isinstance(raw, datetime) else datetime.strptime(str(raw), "%Y-%m-%d").date()
    if column == "nr_nota":
        return int(raw)
    return Decimal(str(raw)).quantize(Decimal("0.01"))


def read(book: openpyxl.Workbook, sheet: str, columns: dict[str, str]) -> list[dict]:
    if sheet not in book.sheetnames:
        raise SystemExit(f"Missing sheet: {sheet}")
    heads, *rows = book[sheet].iter_rows(values_only=True)
    if missing := [h for h in columns if h not in heads]:
        raise SystemExit(f"{sheet}: missing column: {', '.join(missing)}")
    return [{col: value(col, row[heads.index(h)]) for h, col in columns.items()} for row in rows if any(v is not None for v in row)]


class Book:
    def __init__(self, path: Path) -> None:
        book = openpyxl.load_workbook(path, data_only=True)
        about = {str(k): str(v) for k, v in book["Citeste-ma"].iter_rows(min_row=2, max_col=2, values_only=True) if k}
        days = [datetime.strptime(d, "%d.%m.%Y").date() for d in re.findall(r"\d\d\.\d\d\.\d{4}", about["Perioada"])]
        vat = re.search(r"(\d+(?:[.,]\d+)?)\s*%", about.get("TVA", ""))
        year = days[-1].year
        self.company = {
            "denumire": re.split(r"\s+[–-]\s+", about["Companie"])[0].strip(" ."), "moneda": about.get("Moneda", "RON").strip(" .")[:3],
            "cota_tva": Decimal(vat[1].replace(",", ".")) if vat else None, "perioada_start": days[0], "perioada_sfarsit": days[-1],
            "detalii": json.dumps(about, ensure_ascii=False)}
        balance = read(book, "Balanta_conturi", BALANCE)
        self.accounts = {r["cont"]: r.pop("denumire") for r in balance}
        self.tables = {
            "jurnal_contabil": read(book, "Jurnal_contabil", JOURNAL),
            "balanta_conturi": [{"an": year, **r} for r in balance],
            "cont_profit_pierdere": read(book, "Cont_profit_pierdere", PROFIT),
            "cash_flow": read(book, "Cash_flow", CASH),
            "bilant_simplificat": [{"an": year, "ordine": i, **r} for i, r in enumerate(read(book, "Bilant_simplificat", SHEET), 1)]}
        for r in self.tables["jurnal_contabil"]:
            self.accounts.setdefault(r["cont"], f"Cont {r['cont']}")

    def check(self) -> None:
        """Says what does not add up; loads it anyway."""
        notes, turnover = defaultdict(Decimal), defaultdict(Decimal)
        for r in self.tables["jurnal_contabil"]:
            notes[r["nr_nota"]] += r["suma"] if r["tip_rulaj"] == "Debit" else -r["suma"]
            turnover[r["cont"], r["tip_rulaj"]] += r["suma"]
        if bad := [n for n, diff in notes.items() if diff]:
            print(f"  ! Journal entries that do not balance: {bad}")
        for r in self.tables["balanta_conturi"]:
            if (turnover[r["cont"], "Debit"], turnover[r["cont"], "Credit"]) != (r["rulaj_debitor"], r["rulaj_creditor"]):
                print(f"  ! {r['cont']}: the trial balance does not match the journal")
        bank = sum(r["sold_final_debitor"] - r["sold_final_creditor"] for r in self.tables["balanta_conturi"] if r["cont"] == "5121")
        cash = max(self.tables["cash_flow"], key=lambda r: r["luna"])["numerar_final"]
        if bank != cash:
            print(f"  ! Bank in the trial balance (5121): {bank:,}, in Cash_flow: {cash:,}")


def load(book: Book, username: str | None) -> None:
    cnx = pyodbc.connect(connection_string(), autocommit=False, timeout=5)
    cur = cnx.cursor()
    user = None
    if username:
        row = cur.execute("SELECT id FROM dbo.users WHERE username=?", username).fetchone()
        if not row:
            raise SystemExit(f"No such user: {username}")
        user = row[0]
    c = book.company
    row = cur.execute("SELECT id FROM dbo.companii WHERE denumire=? AND ISNULL(user_id, 0)=?", c["denumire"], user or 0).fetchone()
    if row:
        cid = row[0]
        cur.execute(f"UPDATE dbo.companii SET {', '.join(f'{k}=?' for k in c)} WHERE id=?", *c.values(), cid)
        for table in book.tables:
            cur.execute(f"DELETE FROM dbo.{table} WHERE companie_id=?", cid)
    else:
        cid = cur.execute(f"INSERT INTO dbo.companii (user_id, {', '.join(c)}) OUTPUT INSERTED.id VALUES (?{',?' * len(c)})",
                          user, *c.values()).fetchone()[0]
    for cont, name in book.accounts.items():
        cur.execute("INSERT INTO dbo.plan_conturi (cont, denumire) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont=?)",
                    cont, name, cont)
    for table, rows in book.tables.items():
        cur.executemany(f"INSERT INTO dbo.{table} (companie_id, {', '.join(rows[0])}) VALUES (?{',?' * len(rows[0])})",
                        [(cid, *r.values()) for r in rows])
        print(f"  {table}: {len(rows)} rows")
    cnx.commit()
    cnx.close()
    print(f"  Done: {c['denumire']}, companie_id = {cid}")


def literal(v: object) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, date):
        return f"'{v:%Y%m%d}'"
    if isinstance(v, str):
        return "N'" + v.replace("'", "''") + "'"
    return str(v)


def script(book: Book) -> str:
    """Everything for an empty SQL Server: opened in Management Studio, F5."""
    c = book.company
    out = ["IF DB_ID('Hackathon') IS NULL CREATE DATABASE Hackathon;\nGO\nUSE Hackathon;\nGO\n",
           TABLES.read_text(encoding="utf-8-sig"),
           "-- ============ Demo data from the Excel file ============\n\nSET NOCOUNT ON; SET XACT_ABORT ON;\nBEGIN TRANSACTION;\n"
           f"DECLARE @c INT = (SELECT id FROM dbo.companii WHERE denumire = {literal(c['denumire'])} AND user_id IS NULL);\n"
           "IF @c IS NULL\nBEGIN\n"
           f"  INSERT INTO dbo.companii ({', '.join(c)}) VALUES ({', '.join(map(literal, c.values()))});\n"
           "  SET @c = SCOPE_IDENTITY();\nEND\n"]
    out += [f"DELETE FROM dbo.{t} WHERE companie_id = @c;\n" for t in book.tables]
    out += [f"IF NOT EXISTS (SELECT 1 FROM dbo.plan_conturi WHERE cont = '{k}') INSERT INTO dbo.plan_conturi (cont, denumire) VALUES ('{k}', {literal(v)});\n"
            for k, v in book.accounts.items()]
    for table, rows in book.tables.items():
        for i in range(0, len(rows), 500):  # SQL Server takes at most 1000 at once
            out.append(f"INSERT INTO dbo.{table} (companie_id, {', '.join(rows[0])}) VALUES\n"
                       + ",\n".join(f"(@c, {', '.join(map(literal, r.values()))})" for r in rows[i:i + 500]) + ";\n")
    out.append("COMMIT;\nGO\n\nSELECT 'Done' AS status, (SELECT COUNT(*) FROM dbo.jurnal_contabil) AS journal_lines;\nGO\n")
    return "\n".join(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("file", type=Path)
    parser.add_argument("--user")
    parser.add_argument("--sql", type=Path)
    args = parser.parse_args()
    load_dotenv(ROOT / ".env", encoding="utf-8-sig")
    book = Book(args.file)
    book.check()
    if args.sql:
        args.sql.write_text(script(book), encoding="utf-8-sig", newline="\r\n")
        print(f"  Done: {args.sql}")
    else:
        load(book, args.user)
