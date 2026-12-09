import { Check, Minus, Sigma } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { formatNumber, locale, useLang, useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { datasetStore, removeCompany } from "../store";
import { S } from "../strings";
import type { Dataset, SheetKind } from "../types";
import { Loading } from "./common";
import { UploadBox } from "./UploadBox";

const KINDS: SheetKind[] = ["pnl", "cash", "balance", "journal", "trial", "info"];

export function DataPage() {
  const t = useT(S);
  const hydrated = useHydrated();
  const dataset = datasetStore.use();
  if (!hydrated) return <Loading />;
  return (
    <main className="mx-auto max-w-3xl px-5 py-8 sm:px-10">
      <h1 className="font-display text-3xl">{t("dataTitle")}</h1>
      <p className="mt-2 text-lg text-muted-foreground">{t("dataLead")}</p>
      {dataset && <Current d={dataset} />}
      <section id="incarca" className="mt-10 scroll-mt-20">
        {dataset && (
          <>
            <h2 className="font-display text-xl">{t("replaceTitle")}</h2>
            <p className="mt-1 mb-4 text-muted-foreground">{t("replaceHint")}</p>
          </>
        )}
        <div className={dataset ? undefined : "mt-8"}>
          <UploadBox compact />
        </div>
      </section>
    </main>
  );
}

function Current({ d }: { d: Dataset }) {
  const t = useT(S);
  const lang = useLang();
  const counts: Record<SheetKind, string> = {
    journal: t("rows", { n: formatNumber(d.journal.length, lang) }),
    trial: t("rows", { n: d.trial.length }),
    pnl: t("monthsN", { n: d.pnl.length }),
    cash: t("monthsN", { n: d.cash.length }),
    balance: t("rows", { n: d.balance.length }),
    info: t("rows", { n: d.notes.length }),
  };
  const sheetName = (w: { sheet?: string }) =>
    w.sheet && (KINDS as string[]).includes(w.sheet) ? t(`k_${w.sheet as SheetKind}`) : (w.sheet ?? "");
  return (
    <>
      <section className="mt-8 rounded-lg border border-border bg-card p-5">
        <p className="text-sm font-medium text-muted-foreground">{t(d.example ? "currentSource" : "currentFile")}</p>
        <p className="mt-1 text-xl font-bold break-words">{d.example ? t("fromDatabase") : d.fileName}</p>
        <p className="mt-1 text-muted-foreground">
          {d.company ? `${d.company} · ` : ""}
          {d.period ? `${t("period")}: ${d.period} · ` : ""}
          {t(d.example ? "loadedExample" : "loadedOn", {
            date: new Intl.DateTimeFormat(locale(lang), { dateStyle: "long" }).format(new Date(d.importedAt)),
          })}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="font-display text-xl">{t("whatWeFound")}</h2>
        <ul className="mt-4 divide-y divide-border rounded-md border border-border">
          {KINDS.map((kind) => {
            const state = d.found[kind];
            const Icon = state === "sheet" ? Check : state === "journal" ? Sigma : Minus;
            return (
              <li key={kind} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-3.5">
                <span
                  className={
                    "flex size-7 items-center justify-center rounded-full " +
                    (state === "none" ? "bg-muted text-muted-foreground" : "bg-good-soft text-good")
                  }
                >
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{t(`k_${kind}`)}</span>
                  <span className="block text-sm text-muted-foreground">
                    {state === "sheet" ? t("foundYes") : state === "journal" ? t("foundCalc") : t("foundNo")}
                  </span>
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {state === "none" ? "" : counts[kind]}
                </span>
              </li>
            );
          })}
        </ul>
        {d.warnings.length > 0 && (
          <ul className="mt-4 space-y-2">
            {d.warnings.map((w, i) => (
              <li key={i} className="rounded-md border-l-4 border-warn bg-warn-soft p-3">
                {t(`w_${w.code}`, { sheet: sheetName(w), count: w.count ?? 0 })}
              </li>
            ))}
          </ul>
        )}
      </section>

      {d.notes.length > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-xl">{t("notesTitle")}</h2>
          <dl className="mt-4 space-y-3">
            {d.notes.map((n) => (
              <div key={n.field} className="grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <dt className="font-semibold">{n.field}</dt>
                <dd className="text-muted-foreground">{n.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {!d.example && <section className="mt-8">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" className="border-bad text-bad hover:bg-bad-soft hover:text-bad">
              {t("removeData")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("removeConfirmTitle")}</AlertDialogTitle>
              <AlertDialogDescription>{t("removeConfirmBody")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  removeCompany().then(
                    () => toast.success(t("removed")),
                    () => toast.error(t("errOther")),
                  );
                }}
              >
                {t("confirmRemove")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>}
    </>
  );
}
