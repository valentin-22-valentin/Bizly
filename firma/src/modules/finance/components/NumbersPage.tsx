import { getRouteApi, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarClock,
  ChevronRight,
  CreditCard,
  HeartPulse,
  List,
  MessageCircle,
  PieChart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatMoney, formatMonth, formatPct, useLang, useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { focusText } from "../answers";
import { assistant } from "../assistant";
import { askSearch, headlines, type DetailId, type Headline } from "../details";
import { healthScore } from "../insights";
import type { Metrics } from "../metrics";
import { useFinance } from "../store";
import { S } from "../strings";
import type { Dataset } from "../types";
import { CashChart } from "./Charts";
import { Loading, NeedData } from "./common";
import {
  CashDetail,
  CostsDetail,
  EntriesDetail,
  NextDetail,
  OwedDetail,
  ProfitDetail,
  SalesDetail,
} from "./Details";
import { AlertList } from "./AlertList";
import { ScoreRing, StatusPill } from "./StatusPill";

const route = getRouteApi("/cifre");

const ICON: Record<DetailId, LucideIcon> = {
  bani: Wallet,
  vanzari: TrendingUp,
  cheltuieli: CreditCard,
  profit: PieChart,
  clienti: Users,
  furnizori: Truck,
  urmeaza: CalendarClock,
  scor: HeartPulse,
  inregistrari: List,
};

/** "/cifre": the big cards, or the detail of one figure when the address names it. */
export function NumbersPage() {
  const hydrated = useHydrated();
  const { dataset, metrics } = useFinance();
  const { d } = route.useSearch();
  if (!hydrated) return <Loading />;
  if (!dataset || !metrics) return <NeedData />;
  return d ? <Detail id={d} dataset={dataset} metrics={metrics} /> : <Cards dataset={dataset} metrics={metrics} />;
}

interface Props {
  dataset: Dataset;
  metrics: Metrics;
}

export function AskAbout({ id }: { id: DetailId }) {
  const t = useT(S);
  const lang = useLang();
  return (
    <Button size="xl" className="w-full sm:w-auto" onClick={() => assistant.open(askSearch(id, lang))}>
      <MessageCircle aria-hidden />
      {t("askAbout")}
    </Button>
  );
}

function Cards({ dataset, metrics: m }: Props) {
  const t = useT(S);
  const lang = useLang();
  const money = (v: number) => formatMoney(v, lang, dataset.currency);
  const cards = useMemo(() => headlines(dataset, m), [dataset, m]);
  const month = cards.find((c) => c.id !== "bani")?.month ?? cards[0]?.month;
  const more: { id: DetailId; value?: string }[] = [
    { id: "clienti", ...(m.position.receivables != null ? { value: money(m.position.receivables) } : {}) },
    { id: "furnizori", ...(m.position.payables != null ? { value: money(m.position.payables) } : {}) },
    ...(m.forecast.length ? [{ id: "urmeaza" as const }] : []),
    { id: "scor", value: `${healthScore(m).score}/100` },
    { id: "inregistrari" },
  ];
  return (
    <main className="mx-auto max-w-5xl px-4 pt-4 pb-8 sm:px-6 sm:pt-6">
      <StatusPill />
      <h1 className="font-display mt-6 text-3xl">{t("numbersTitle")}</h1>
      {month && <p className="mt-1 text-muted-foreground">{t("latestMonth", { month: formatMonth(month, lang) })}</p>}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <HeadlineCard key={c.id} card={c} currency={dataset.currency} />
        ))}
      </div>

      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {m.monthly.length > 1 && (
          <Link
            to="/cifre"
            search={{ d: "profit" }}
            className="block rounded-lg border border-border bg-card p-4 hover:border-foreground"
          >
            <h2 className="font-semibold">{t("profitChart")}</h2>
            <p className="mb-2 text-sm text-muted-foreground">{t("profitChartHint")}</p>
            <CashChart compact cash={m.monthly.map((p) => ({ month: p.month, closing: p.result }))} label={t("left")} />
          </Link>
        )}
        <section aria-label={t("moreNumbers")} className="overflow-hidden rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 font-semibold">{t("moreNumbers")}</h2>
          <ul className="divide-y divide-border">
            {more.map((row) => {
              const Icon = ICON[row.id];
              return (
                <li key={row.id}>
                  <Link
                    to="/cifre"
                    search={{ d: row.id }}
                    className="grid min-h-13 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 px-4 py-3 hover:bg-accent"
                  >
                    <Icon className="size-5 text-muted-foreground" aria-hidden />
                    <span className="min-w-0">{t(`d_${row.id}`)}</span>
                    <span className="font-semibold tabular-nums">{row.value ?? ""}</span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {m.alerts.length > 0 && (
        <>
          <h2 className="font-display mt-10 text-xl">{t("needToKnow")}</h2>
          <div className="mt-3">
            <AlertList dataset={dataset} metrics={m} limit={4} />
          </div>
        </>
      )}
    </main>
  );
}

export function HeadlineCard({ card, currency }: { card: Headline; currency: string }) {
  const t = useT(S);
  const lang = useLang();
  const loss = card.id === "profit" && card.value < 0;
  const negative = (card.id === "profit" || card.id === "bani") && card.value < 0;
  const delta =
    card.delta == null
      ? null
      : card.deltaUnit === "pct"
        ? formatPct(Math.abs(card.delta), lang)
        : formatMoney(Math.abs(card.delta), lang, currency);
  const Arrow = (card.delta ?? 0) < 0 ? ArrowDown : ArrowUp;
  return (
    <Link
      to="/cifre"
      search={{ d: card.id }}
      className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 hover:border-foreground"
    >
      <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-sm font-medium text-muted-foreground">
        <span className="truncate">{t(loss ? "h_loss" : `h_${card.id}`)}</span>
        <ChevronRight className="size-4" aria-hidden />
      </span>
      <span className={cn("mt-1.5 text-xl font-bold tracking-tight break-words tabular-nums sm:text-2xl", negative && "text-bad")}>
        {formatMoney(loss ? Math.abs(card.value) : card.value, lang, currency)}
      </span>
      {delta && (
        <span
          className={cn(
            "mt-1 text-sm font-semibold",
            card.good === true && "text-good",
            card.good === false && "text-bad",
          )}
        >
          {card.good == null ? (
            t("sameAsBefore")
          ) : loss ? (
            t(card.good ? "lossSmaller" : "lossBigger", { v: delta })
          ) : (
            <>
              <Arrow className="mr-0.5 inline size-4 align-[-0.15em]" aria-hidden />
              {(card.delta ?? 0) < 0 ? "−" : "+"}
              {delta} <span className="font-normal text-muted-foreground">{t("vsBefore")}</span>
            </>
          )}
        </span>
      )}
    </Link>
  );
}

function Detail({ id, dataset: d, metrics: m }: Props & { id: DetailId }) {
  const t = useT(S);
  const lang = useLang();
  const props = { d, m };
  return (
    <main className="mx-auto max-w-3xl px-4 pt-3 pb-8 sm:px-6 sm:pt-6">
      <Link to="/cifre" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        {t("backNumbers")}
      </Link>
      <h1 className="font-display mt-1 text-3xl">{t(`d_${id}`)}</h1>
      <p className="mt-1 text-muted-foreground">
        {d.company ?? t("yourCompany")}
        {d.period ? ` · ${d.period}` : ""}
      </p>
      <div className="mt-6 space-y-6">
        {id === "bani" && <CashDetail {...props} />}
        {id === "vanzari" && <SalesDetail {...props} />}
        {id === "cheltuieli" && <CostsDetail {...props} />}
        {id === "profit" && <ProfitDetail {...props} />}
        {id === "clienti" && <OwedDetail {...props} side="clients" />}
        {id === "furnizori" && <OwedDetail {...props} side="suppliers" />}
        {id === "urmeaza" && <NextDetail {...props} />}
        {id === "inregistrari" && <EntriesDetail d={d} />}
        {id === "scor" && (
          <>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
              <ScoreRing health={healthScore(m)} />
              <p className="text-xl leading-tight font-bold">
                {healthScore(m).score} {t("scoreOf")} — {focusText(healthScore(m), lang)}
              </p>
            </div>
            <p className="max-w-3xl text-lg">{t("scoreIntro")}</p>
            <AlertList dataset={d} metrics={m} />
          </>
        )}
        <div className="no-print pt-2">
          <AskAbout id={id} />
        </div>
      </div>
    </main>
  );
}
