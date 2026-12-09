/**
 * Turns the raw sheets of the accountant's Excel file into a Dataset.
 * Pure (no browser APIs), tolerant to renamed sheets, reordered or extra columns,
 * numbers typed as text and missing summary sheets (rebuilt from the journal).
 */
import type {
  BalanceItem,
  BalanceKind,
  CashMonth,
  Dataset,
  ImportWarning,
  JournalLine,
  PnlMonth,
  RawSheet,
  SheetKind,
  TrialRow,
} from "../types";

export function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let s = value.replace(/[^\d,.\-()]/g, "");
  if (!s || !/\d/.test(s)) return null;
  const negative = s.startsWith("(") || s.startsWith("-");
  s = s.replace(/[()\-]/g, "");
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // The later separator is the decimal one.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const decimals = s.length - lastComma - 1;
    s = decimals === 3 && s.indexOf(",") === lastComma ? s.replace(",", "") : s.replace(/,/g, ".");
    if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  } else if ((s.match(/\./g) ?? []).length > 1) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Any date-ish cell -> "YYYY-MM-DD", or null. */
export function toDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // Date-only cells can land on either side of midnight depending on the time zone; +12h is safe.
    const d = new Date(value.getTime() + 12 * 3600 * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  if (typeof value === "number" && value > 20000 && value < 80000) {
    return toDate(new Date(Math.round((value - 25569) * 86400 * 1000)));
  }
  if (typeof value !== "string") return null;
  const s = value.trim();
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/.exec(s);
  if (m) return `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3] ?? 1))}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) return `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  m = /^(\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[2]}-${pad(Number(m[1]))}-01`;
  return null;
}

export function toMonth(value: unknown): string | null {
  const d = toDate(value);
  if (!d) return null;
  const month = Number(d.slice(5, 7));
  return month >= 1 && month <= 12 ? d.slice(0, 7) : null;
}

const SHEET_HINTS: Record<SheetKind, string[]> = {
  info: ["citeste", "readme", "read me", "info"],
  journal: ["jurnal", "journal"],
  trial: ["balanta", "trial"],
  pnl: ["profit", "pierdere", "p l", "pnl"],
  cash: ["cash", "flux", "numerar"],
  balance: ["bilant", "balance sheet"],
};

function classifySheet(name: string): SheetKind | null {
  const n = norm(name);
  for (const kind of Object.keys(SHEET_HINTS) as SheetKind[]) {
    if (SHEET_HINTS[kind].some((h) => n.includes(h))) return kind;
  }
  return null;
}

function splitHeader(rows: unknown[][]): { header: string[]; body: unknown[][] } {
  const at = rows.findIndex((r) => r.filter((c) => c != null && String(c).trim() !== "").length >= 2);
  if (at < 0) return { header: [], body: [] };
  return { header: (rows[at] ?? []).map(norm), body: rows.slice(at + 1) };
}

function rawHeader(rows: unknown[][]): string[] {
  const at = rows.findIndex((r) => r.filter((c) => c != null && String(c).trim() !== "").length >= 2);
  return at < 0 ? [] : (rows[at] ?? []).map((c) => String(c ?? "").trim());
}

function findCol(header: string[], test: (h: string) => boolean): number {
  return header.findIndex((h) => h !== "" && test(h));
}

const text = (v: unknown) => (v == null ? "" : String(v).trim());

function parseJournal(rows: unknown[][]): { lines: JournalLine[]; skipped: number } {
  const { header, body } = splitHeader(rows);
  const col = {
    note: findCol(header, (h) => h.includes("nota") || h.startsWith("nr") || h.includes("entry")),
    date: findCol(header, (h) => h.startsWith("data") || h.includes("date")),
    doc: findCol(header, (h) => h.includes("document")),
    desc: findCol(header, (h) => h.includes("explica") || h.includes("descri")),
    partner: findCol(header, (h) => h.includes("partener") || h.includes("partner")),
    account: findCol(header, (h) => h.startsWith("cont") || h.includes("account")),
    amount: findCol(header, (h) => h.includes("suma") || h.includes("amount") || h.includes("valoare")),
    side: findCol(header, (h) => h.includes("rulaj") || (h.includes("tip") && !h.includes("document"))),
    debit: findCol(header, (h) => h === "debit" || h.startsWith("debit ")),
    credit: findCol(header, (h) => h === "credit" || h.startsWith("credit ")),
  };
  const lines: JournalLine[] = [];
  let skipped = 0;
  body.forEach((r, i) => {
    if (r.every((c) => c == null || text(c) === "")) return;
    const date = toDate(r[col.date]);
    const account = text(r[col.account]).replace(/\.0$/, "");
    const base = {
      note: text(r[col.note]) || String(i + 1),
      date: date ?? "",
      docType: text(r[col.doc]),
      description: text(r[col.desc]),
      partner: text(r[col.partner]) || null,
      account,
    };
    if (!date || !account) {
      skipped++;
      return;
    }
    if (col.side >= 0 && col.amount >= 0) {
      const amount = toNumber(r[col.amount]);
      const side = norm(r[col.side]);
      if (amount == null || !(side.startsWith("d") || side.startsWith("c"))) {
        skipped++;
        return;
      }
      lines.push({ ...base, amount, side: side.startsWith("d") ? "D" : "C" });
    } else if (col.debit >= 0 || col.credit >= 0) {
      const d = toNumber(r[col.debit]) ?? 0;
      const c = toNumber(r[col.credit]) ?? 0;
      if (!d && !c) {
        skipped++;
        return;
      }
      if (d) lines.push({ ...base, amount: d, side: "D" });
      if (c) lines.push({ ...base, amount: c, side: "C" });
    } else {
      skipped++;
    }
  });
  return { lines, skipped };
}

function parseTrial(rows: unknown[][]): TrialRow[] {
  const { header, body } = splitHeader(rows);
  const account = findCol(header, (h) => h.startsWith("cont") || h.includes("account"));
  const name = findCol(header, (h) => h.includes("denumire") || h.includes("name"));
  const dt = findCol(header, (h) => h.includes("rulaj") && h.includes("debit"));
  const ct = findCol(header, (h) => h.includes("rulaj") && h.includes("credit"));
  const db = findCol(header, (h) => h.includes("sold") && h.includes("debit"));
  const cb = findCol(header, (h) => h.includes("sold") && h.includes("credit"));
  const out: TrialRow[] = [];
  for (const r of body) {
    const acc = text(r[account]).replace(/\.0$/, "");
    if (!/^\d{2,}/.test(acc)) continue;
    out.push({
      account: acc,
      name: text(r[name]),
      debitTurnover: toNumber(r[dt]) ?? 0,
      creditTurnover: toNumber(r[ct]) ?? 0,
      debitBalance: toNumber(r[db]) ?? 0,
      creditBalance: toNumber(r[cb]) ?? 0,
    });
  }
  return out;
}

/** "Chirii 612" -> "Chirii" */
const cleanLabel = (h: string) => h.replace(/\s*\(?\d{3,4}\)?\s*$/, "").trim() || h;

/** Account number written after a cost column's name ("Chirii 612" -> { Chirii: "612" }). */
function pnlAccounts(rows: unknown[][]): Record<string, string> {
  const accounts: Record<string, string> = {};
  for (const h of rawHeader(rows)) {
    const account = /\(?(\d{3,4})\)?\s*$/.exec(h ?? "")?.[1];
    if (account) accounts[cleanLabel(h ?? "")] = account;
  }
  return accounts;
}

function parsePnl(rows: unknown[][]): { months: PnlMonth[]; labels: string[] } {
  const raw = rawHeader(rows);
  const { header, body } = splitHeader(rows);
  type Role = "revenue" | "cogs" | "margin" | "result" | "expense" | "skip";
  const roles: Role[] = header.map((h, i) => {
    if (i === 0 || !h) return "skip";
    if (h.startsWith("venit") || h.startsWith("revenue") || h.startsWith("sales") || h.startsWith("vanzari"))
      return "revenue";
    if (h.startsWith("cost") || h.startsWith("cogs")) return "cogs";
    if (h.startsWith("marja") || h.startsWith("gross")) return "margin";
    if (h.startsWith("rezultat") || h.startsWith("profit") || h.startsWith("result")) return "result";
    if (h.startsWith("total")) return "skip";
    return "expense";
  });
  const labels = roles.flatMap((role, i) => (role === "expense" ? [cleanLabel(raw[i] ?? "")] : []));
  const months: PnlMonth[] = [];
  for (const r of body) {
    const month = toMonth(r[0]);
    if (!month) continue;
    let revenue = 0;
    let cogs = 0;
    let margin: number | null = null;
    let result: number | null = null;
    const expenses: Record<string, number> = {};
    roles.forEach((role, i) => {
      const v = toNumber(r[i]) ?? 0;
      if (role === "revenue") revenue += v;
      else if (role === "cogs") cogs += v;
      else if (role === "margin") margin = v;
      else if (role === "result") result = v;
      else if (role === "expense") {
        const label = cleanLabel(raw[i] ?? "");
        expenses[label] = (expenses[label] ?? 0) + v;
      }
    });
    const grossMargin = margin ?? revenue - cogs;
    const opex = Object.values(expenses).reduce((a, b) => a + b, 0);
    months.push({ month, revenue, cogs, grossMargin, expenses, result: result ?? grossMargin - opex });
  }
  months.sort((a, b) => a.month.localeCompare(b.month));
  return { months, labels: [...new Set(labels)] };
}

function parseCash(rows: unknown[][], opening: number): { months: CashMonth[]; labels: string[] } {
  const raw = rawHeader(rows);
  const { header, body } = splitHeader(rows);
  type Role = "in" | "out" | "net" | "closing" | "skip";
  const roles: Role[] = header.map((h, i) => {
    if (i === 0 || !h) return "skip";
    if (h.includes("flux net") || h.startsWith("net") || h.includes("net cash")) return "net";
    if (h.startsWith("numerar") || h.startsWith("sold") || h.includes("closing") || h.includes("final"))
      return "closing";
    if (h.startsWith("incasari") || h.startsWith("intrari") || h.includes("inflow") || h.includes("receipts"))
      return "in";
    if (h.startsWith("total")) return "skip";
    return "out";
  });
  const labels = roles.flatMap((role, i) => (role === "out" ? [raw[i] ?? ""] : []));
  const months: CashMonth[] = [];
  let running = opening;
  const sorted = body
    .map((r) => ({ r, month: toMonth(r[0]) }))
    .filter((x): x is { r: unknown[]; month: string } => x.month != null)
    .sort((a, b) => a.month.localeCompare(b.month));
  for (const { r, month } of sorted) {
    let inflows = 0;
    let net: number | null = null;
    let closing: number | null = null;
    const outflows: Record<string, number> = {};
    roles.forEach((role, i) => {
      const v = toNumber(r[i]);
      if (role === "in") inflows += v ?? 0;
      else if (role === "net") net = v;
      else if (role === "closing") closing = v;
      else if (role === "out") {
        const label = raw[i] ?? "";
        outflows[label] = (outflows[label] ?? 0) + Math.abs(v ?? 0);
      }
    });
    const out = Object.values(outflows).reduce((a, b) => a + b, 0);
    const n = net ?? inflows - out;
    running = closing ?? running + n;
    months.push({ month, inflows, outflows, net: n, closing: running });
  }
  return { months, labels: [...new Set(labels)] };
}

export function balanceKind(label: string): BalanceKind {
  const n = norm(label);
  if (n.includes("total activ") || n.includes("total assets")) return "totalAssets";
  if (n.includes("total pasiv") || n.includes("total liabilit")) return "totalLiabilities";
  if (n.includes("imobiliz") || n.includes("fixed")) return "fixed";
  if (n.includes("stoc") || n.includes("inventor")) return "inventory";
  if (n.includes("credit") || n.includes("imprumut") || n.includes("loan")) return "loans";
  if (n.includes("creant") || n.includes("client") || n.includes("receivable")) return "receivables";
  if (n.includes("disponib") || n.includes("numerar") || n.includes("banc") || n.includes("cash")) return "cash";
  if (n.includes("furnizor") || n.includes("payable") || n.includes("supplier")) return "payables";
  if (n.includes("capital") || n.includes("equity")) return "equity";
  if (n.includes("rezultat") || n.includes("profit") || n.includes("result")) return "result";
  return "other";
}

function parseBalance(rows: unknown[][]): BalanceItem[] {
  const out: BalanceItem[] = [];
  for (const r of rows) {
    const label = text(r[0]);
    const value = toNumber(r[1]);
    if (!label || value == null) continue;
    out.push({ label, value, kind: balanceKind(label) });
  }
  return out;
}

function parseInfo(rows: unknown[][]) {
  const notes: { field: string; text: string }[] = [];
  let company: string | null = null;
  let period: string | null = null;
  let currency: string | null = null;
  rows.slice(1).forEach((r) => {
    const field = text(r[0]);
    const value = text(r[1]);
    if (!field || !value) return;
    notes.push({ field, text: value });
    const f = norm(field);
    if (f.startsWith("compan") || f.startsWith("firma")) {
      company = (value.split(/\s[–—-]\s/)[0] ?? value).trim().replace(/[.]$/, "");
    } else if (f.startsWith("perioada") || f.startsWith("period")) {
      period = value.replace(/[.]$/, "");
    } else if (f.startsWith("moneda") || f.startsWith("currency")) {
      currency = /[A-Z]{3}/.exec(value)?.[0] ?? null;
    }
  });
  return { notes, company, period, currency };
}

const isOpening = (l: JournalLine) => norm(l.docType).includes("sold init") || norm(l.docType).includes("opening");
const isCashAccount = (a: string) => a.startsWith("512") || a.startsWith("531");

function pnlFromJournal(journal: JournalLine[], trial: TrialRow[]) {
  const names = new Map(trial.map((t) => [t.account, t.name]));
  const byMonth = new Map<string, PnlMonth>();
  const labels = new Set<string>();
  for (const l of journal) {
    const cls = l.account[0];
    if ((cls !== "6" && cls !== "7") || norm(l.docType).includes("inchidere")) continue;
    const month = l.date.slice(0, 7);
    const m =
      byMonth.get(month) ?? { month, revenue: 0, cogs: 0, grossMargin: 0, expenses: {}, result: 0 };
    byMonth.set(month, m);
    const signed = l.side === "D" ? l.amount : -l.amount;
    if (cls === "7") m.revenue -= signed;
    else if (l.account.startsWith("60") && !l.account.startsWith("605")) m.cogs += signed;
    else {
      const label = (names.get(l.account) ?? l.account).replace(/^Cheltuieli (cu|privind|de)\s+/i, "");
      const nice = label.charAt(0).toUpperCase() + label.slice(1);
      labels.add(nice);
      m.expenses[nice] = (m.expenses[nice] ?? 0) + signed;
    }
  }
  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  for (const m of months) {
    m.grossMargin = m.revenue - m.cogs;
    m.result = m.grossMargin - Object.values(m.expenses).reduce((a, b) => a + b, 0);
  }
  return { months, labels: [...labels] };
}

function openingCash(journal: JournalLine[]): number {
  return journal
    .filter((l) => isOpening(l) && isCashAccount(l.account))
    .reduce((s, l) => s + (l.side === "D" ? l.amount : -l.amount), 0);
}

function cashFromJournal(journal: JournalLine[]) {
  const byMonth = new Map<string, CashMonth>();
  const labels = new Set<string>();
  for (const l of journal) {
    if (!isCashAccount(l.account) || isOpening(l)) continue;
    const month = l.date.slice(0, 7);
    const m = byMonth.get(month) ?? { month, inflows: 0, outflows: {}, net: 0, closing: 0 };
    byMonth.set(month, m);
    if (l.side === "D") m.inflows += l.amount;
    else {
      const label = l.description || l.docType || "-";
      labels.add(label);
      m.outflows[label] = (m.outflows[label] ?? 0) + l.amount;
    }
  }
  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  let running = openingCash(journal);
  for (const m of months) {
    m.net = m.inflows - Object.values(m.outflows).reduce((a, b) => a + b, 0);
    running += m.net;
    m.closing = running;
  }
  return { months, labels: [...labels] };
}

export function buildDataset(sheets: RawSheet[], fileName: string, now = new Date()): Dataset {
  const warnings: ImportWarning[] = [];
  const byKind = new Map<SheetKind, RawSheet>();
  for (const s of sheets) {
    const kind = classifySheet(s.name);
    if (kind && !byKind.has(kind)) byKind.set(kind, s);
    else if (!kind) warnings.push({ code: "unknown_sheet", sheet: s.name });
  }

  const info = parseInfo(byKind.get("info")?.rows ?? []);
  const j = parseJournal(byKind.get("journal")?.rows ?? []);
  const journal = j.lines;
  if (j.skipped > 0) warnings.push({ code: "skipped_rows", sheet: "journal", count: j.skipped });
  const trial = parseTrial(byKind.get("trial")?.rows ?? []);

  const found: Dataset["found"] = {
    info: byKind.has("info") ? "sheet" : "none",
    journal: journal.length ? "sheet" : "none",
    trial: trial.length ? "sheet" : "none",
    pnl: "none",
    cash: "none",
    balance: "none",
  };

  let pnl = byKind.has("pnl") ? parsePnl(byKind.get("pnl")?.rows ?? []) : { months: [], labels: [] };
  if (pnl.months.length) found.pnl = "sheet";
  else if (journal.length) {
    pnl = pnlFromJournal(journal, trial);
    if (pnl.months.length) {
      found.pnl = "journal";
      warnings.push({ code: "derived_from_journal", sheet: "pnl" });
    }
  }

  let cash = byKind.has("cash")
    ? parseCash(byKind.get("cash")?.rows ?? [], openingCash(journal))
    : { months: [], labels: [] };
  if (cash.months.length) found.cash = "sheet";
  else if (journal.length) {
    cash = cashFromJournal(journal);
    if (cash.months.length) {
      found.cash = "journal";
      warnings.push({ code: "derived_from_journal", sheet: "cash" });
    }
  }

  const balance = parseBalance(byKind.get("balance")?.rows ?? []);
  if (balance.length) found.balance = "sheet";

  (Object.keys(found) as SheetKind[]).forEach((kind) => {
    if (found[kind] === "none" && kind !== "info") warnings.push({ code: "missing_sheet", sheet: kind });
  });

  const debit = journal.filter((l) => l.side === "D").reduce((s, l) => s + l.amount, 0);
  const credit = journal.filter((l) => l.side === "C").reduce((s, l) => s + l.amount, 0);
  if (Math.abs(debit - credit) > 1) warnings.push({ code: "unbalanced_journal" });

  const ta = balance.find((b) => b.kind === "totalAssets")?.value;
  const tl = balance.find((b) => b.kind === "totalLiabilities")?.value;
  if (ta != null && tl != null && Math.abs(ta - tl) > 1) warnings.push({ code: "balance_mismatch" });

  const months = pnl.months.map((m) => m.month);
  const derivedPeriod =
    months.length > 0 ? `${months[0] ?? ""} – ${months[months.length - 1] ?? ""}` : null;

  return {
    fileName,
    importedAt: now.toISOString(),
    company: info.company,
    period: info.period ?? derivedPeriod,
    currency: info.currency ?? "RON",
    notes: info.notes,
    journal,
    trial,
    pnl: pnl.months,
    expenseLabels: pnl.labels,
    expenseAccounts: found.pnl === "sheet" ? pnlAccounts(byKind.get("pnl")?.rows ?? []) : {},
    cash: cash.months,
    outflowLabels: cash.labels,
    balance,
    found,
    warnings,
  };
}

export function hasUsableData(d: Dataset): boolean {
  return d.pnl.length > 0 || d.cash.length > 0 || d.journal.length > 0;
}
