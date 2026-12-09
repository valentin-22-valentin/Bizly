import { Link } from "@tanstack/react-router";
import { ChevronRight, Download, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { downloadBlob } from "@/shared/download";
import { formatMonth, useLang, useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { changeText, formatPeriod } from "../answers";
import { assistant } from "../assistant";
import { askSearch, detailForChange } from "../details";
import { changeSummary, type Change, type ChangeKind } from "../insights";
import type { Metrics } from "../metrics";
import { accountantSheets, buildReport, reportHtml } from "../reports";
import { useFinance } from "../store";
import { S } from "../strings";
import type { Dataset } from "../types";
import { Loading, NeedData } from "./common";
import { StatusPill } from "./StatusPill";

type StoryKey = "st_sales" | "st_profit" | "st_costs" | "st_cash" | "st_clients" | "st_quiet";
const STORY: Record<ChangeKind, StoryKey> = {
  sales_up: "st_sales",
  sales_down: "st_sales",
  left_more: "st_profit",
  left_less: "st_profit",
  loss_smaller: "st_profit",
  loss_bigger: "st_profit",
  unusual_expense: "st_costs",
  cash_up: "st_cash",
  cash_down: "st_cash",
  collected: "st_clients",
  late_client: "st_clients",
  quiet: "st_quiet",
};
const DOT = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", info: "bg-foreground" } as const;

/** "/rapoarte": what changed, as tappable stories, then the reports to download. */
export function ReportsPage() {
  const hydrated = useHydrated();
  const { dataset, metrics } = useFinance();
  if (!hydrated) return <Loading />;
  if (!dataset || !metrics) return <NeedData />;
  return <Reports dataset={dataset} metrics={metrics} />;
}

function Reports({ dataset: d, metrics: m }: { dataset: Dataset; metrics: Metrics }) {
  const t = useT(S);
  const lang = useLang();
  const changes = useMemo(() => changeSummary(d, m), [d, m]);
  const [story, setStory] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const lastMonth = m.months.at(-1);
  const items = changes?.items ?? [];
  const open = story == null ? undefined : items[story];

  async function download(id: "monthly" | "annual" | "accountant") {
    setBusy(id);
    try {
      if (id === "accountant") {
        const XLSX = await import("xlsx");
        const book = XLSX.utils.book_new();
        for (const sheet of accountantSheets(d, m, lang)) {
          XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name);
        }
        const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
        downloadBlob(
          new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
          lang === "ro" ? "pentru-contabil.xlsx" : "for-accountant.xlsx",
        );
      } else {
        const html = reportHtml(buildReport(id, d, m, changes, lang), lang);
        const name =
          id === "monthly"
            ? `${lang === "ro" ? "raport-lunar" : "monthly-report"}${lastMonth ? `-${lastMonth}` : ""}.html`
            : lang === "ro"
              ? "raport-anual.html"
              : "yearly-report.html";
        downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), name);
      }
      toast.success(t("downloaded"));
    } catch (e) {
      console.error(e);
      toast.error(t("downloadFail"));
    } finally {
      setBusy(null);
    }
  }

  const reports = [
    { id: "monthly" as const, title: t("r_monthly"), hint: t("r_monthly_d", { month: lastMonth ? formatMonth(lastMonth, lang) : "" }) },
    { id: "annual" as const, title: t("r_annual"), hint: t("r_annual_d") },
    { id: "accountant" as const, title: t("r_accountant"), hint: t("r_accountant_d") },
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 pt-4 pb-8 sm:px-6 sm:pt-6">
      <StatusPill />
      <h1 className="font-display mt-6 text-3xl">{t("reportsTitle")}</h1>

      {changes && items.length > 0 && (
        <section aria-label={t("changedTitle")} className="mt-6">
          <h2 className="font-display text-xl">{t("changedTitle")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(changes.mode === "week" ? "changedWeek" : "changedMonth", {
              period: formatPeriod(changes.from, changes.to, lang),
            })}
          </p>
          <ul className="-mx-4 mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-3">
            {items.map((c, i) => (
              <li key={`${c.kind}-${i}`} className="w-64 shrink-0 snap-start sm:w-auto">
                <button
                  type="button"
                  onClick={() => setStory(i)}
                  className="flex h-full w-full flex-col rounded-lg border border-border bg-card p-4 text-left hover:border-foreground"
                >
                  <span className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-sm font-medium text-muted-foreground">
                    <span className={cn("size-2 rounded-full", DOT[c.tone])} aria-hidden />
                    <span className="truncate">{t(STORY[c.kind])}</span>
                    <ChevronRight className="size-4" aria-hidden />
                  </span>
                  <span className="mt-2 line-clamp-3 font-medium">{changeText(c, lang, d.currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className="font-display mt-10 text-xl">{t("reportsAvail")}</h2>
      <ul className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {reports.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void download(r.id)}
              aria-label={t("downloadReport", { name: r.title })}
              className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 p-4 text-left hover:bg-accent disabled:opacity-60"
            >
              <span className="min-w-0">
                <span className="block font-semibold">{r.title}</span>
                <span className="block text-sm text-muted-foreground">{r.hint}</span>
              </span>
              <span className="flex size-10 items-center justify-center rounded-md border border-input bg-background">
                {busy === r.id ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Download className="size-5" aria-hidden />}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">{t("reportsNote")}</p>

      <Dialog open={open !== undefined} onOpenChange={(o) => !o && setStory(null)}>
        <DialogContent className="max-w-md">
          {open && story != null && (
            <StoryCard
              change={open}
              index={story}
              count={items.length}
              currency={d.currency}
              onMove={(to) => setStory(to < 0 || to >= items.length ? null : to)}
            />
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}

function StoryCard({
  change,
  index,
  count,
  currency,
  onMove,
}: {
  change: Change;
  index: number;
  count: number;
  currency: string;
  onMove: (to: number) => void;
}) {
  const t = useT(S);
  const lang = useLang();
  const detail = detailForChange(change.kind);
  return (
    <>
      <div className="flex gap-1 pr-8" aria-hidden>
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= index ? "bg-foreground" : "bg-border")} />
        ))}
      </div>
      <DialogHeader className="text-left">
        <DialogTitle className="flex items-center gap-2.5 text-lg">
          <span className={cn("size-2.5 shrink-0 rounded-full", DOT[change.tone])} aria-hidden />
          {t(STORY[change.kind])}
        </DialogTitle>
        <DialogDescription>{t("storyOf", { i: index + 1, n: count })}</DialogDescription>
      </DialogHeader>
      <p className="text-xl leading-snug font-semibold">{changeText(change, lang, currency)}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="strong">
          <Link to="/cifre" search={{ d: detail }}>
            {t("seeDetail")}
          </Link>
        </Button>
        <Button
          variant="strong"
          onClick={() => {
            onMove(-1);
            assistant.open(askSearch(detail, lang));
          }}
        >
          {t("askAbout")}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-border pt-4">
        <Button variant="outline" size="lg" disabled={index === 0} onClick={() => onMove(index - 1)}>
          {t("storyPrev")}
        </Button>
        <Button size="lg" onClick={() => onMove(index + 1)}>
          {index === count - 1 ? t("storyDone") : t("storyNext")}
        </Button>
      </div>
    </>
  );
}
