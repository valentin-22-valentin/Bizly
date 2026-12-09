export interface JournalLine {
  note: string;
  date: string; // YYYY-MM-DD
  docType: string;
  description: string;
  partner: string | null;
  account: string;
  amount: number;
  side: "D" | "C";
}

export interface TrialRow {
  account: string;
  name: string;
  debitTurnover: number;
  creditTurnover: number;
  debitBalance: number;
  creditBalance: number;
}

export interface PnlMonth {
  month: string; // YYYY-MM
  revenue: number;
  cogs: number;
  grossMargin: number;
  expenses: Record<string, number>;
  result: number;
}

export interface CashMonth {
  month: string;
  inflows: number;
  outflows: Record<string, number>;
  net: number;
  closing: number;
}

export type BalanceKind =
  | "fixed"
  | "inventory"
  | "receivables"
  | "cash"
  | "equity"
  | "loans"
  | "payables"
  | "result"
  | "totalAssets"
  | "totalLiabilities"
  | "other";

export interface BalanceItem {
  label: string;
  value: number;
  kind: BalanceKind;
}

export type SheetKind = "info" | "journal" | "trial" | "pnl" | "cash" | "balance";
export type SheetSource = "sheet" | "journal" | "none";

export interface ImportWarning {
  code:
    | "missing_sheet"
    | "derived_from_journal"
    | "unbalanced_journal"
    | "skipped_rows"
    | "balance_mismatch"
    | "unknown_sheet";
  sheet?: string;
  count?: number;
}

export interface Dataset {
  /** Not the user's own: the company everybody may look at. */
  example?: boolean;
  fileName: string;
  importedAt: string;
  company: string | null;
  period: string | null;
  currency: string;
  notes: { field: string; text: string }[];
  journal: JournalLine[];
  trial: TrialRow[];
  pnl: PnlMonth[];
  expenseLabels: string[];
  /** Cost name -> account number, when the file writes it in the column title. */
  expenseAccounts?: Record<string, string>;
  cash: CashMonth[];
  outflowLabels: string[];
  balance: BalanceItem[];
  found: Record<SheetKind, SheetSource>;
  warnings: ImportWarning[];
}

export interface RawSheet {
  name: string;
  rows: unknown[][];
}
