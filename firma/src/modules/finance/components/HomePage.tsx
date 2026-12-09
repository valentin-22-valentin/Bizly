import { getRouteApi, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useLang, useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { focusText } from "../answers";
import { assistant } from "../assistant";
import { headlines } from "../details";
import { healthScore } from "../insights";
import type { Metrics } from "../metrics";
import { useFinance } from "../store";
import { S } from "../strings";
import type { Dataset } from "../types";
import { AlertList } from "./AlertList";
import { Loading } from "./common";
import { HeadlineCard } from "./NumbersPage";
import { BAND, ScoreRing } from "./StatusPill";
import { Welcome } from "./Welcome";

const route = getRouteApi("/");

/** "/": the product page until a file is loaded, then the short overview of the business. */
export function HomePage() {
  const hydrated = useHydrated();
  const { dataset, metrics } = useFinance();
  const { q, quick } = route.useSearch();
  const navigate = route.useNavigate();

  // Older links carried the question in the address: hand it to the assistant and clean the address.
  useEffect(() => {
    if (!q && !quick) return;
    assistant.open({ ...(q ? { q } : {}), ...(quick ? { quick } : {}) });
    void navigate({ to: ".", search: {}, replace: true });
  }, [q, quick, navigate]);

  if (!hydrated) return <Loading />;
  if (!dataset || !metrics) return <Welcome />;
  return <Overview dataset={dataset} metrics={metrics} />;
}

/** Only what the owner needs at a glance: the state of the business, four figures, the top things to know. */
function Overview({ dataset, metrics }: { dataset: Dataset; metrics: Metrics }) {
  const t = useT(S);
  const lang = useLang();
  const health = useMemo(() => healthScore(metrics), [metrics]);
  const cards = useMemo(() => headlines(dataset, metrics), [dataset, metrics]);
  const demo = dataset.example;
  const focus = focusText(health, lang);
  return (
    <main className="mx-auto max-w-4xl px-4 pt-6 pb-24 sm:px-6 sm:pt-12">
      <p className="text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">{dataset.company ?? t("yourCompany")}</span>
        {dataset.period ? ` · ${dataset.period}` : ""}
        {demo && (
          <>
            {" · "}
            <Link to="/date" hash="incarca" className="font-semibold text-foreground underline underline-offset-4">
              {t("demoBannerCta")}
            </Link>
          </>
        )}
      </p>

      <Link
        to="/cifre"
        search={{ d: "scor" }}
        className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 sm:mt-8 sm:gap-7"
      >
        <ScoreRing health={health} />
        <span className="min-w-0">
          <h1 className="font-display text-2xl sm:text-4xl">{t(BAND[health.band].label)}</h1>
          <span className="mt-2 block text-muted-foreground sm:text-lg">{focus.charAt(0).toUpperCase() + focus.slice(1)}</span>
        </span>
      </Link>

      <div className="mt-10 grid grid-cols-2 gap-3 sm:mt-14 lg:grid-cols-4">
        {cards.map((c) => (
          <HeadlineCard key={c.id} card={c} currency={dataset.currency} />
        ))}
      </div>
      <Link
        to="/cifre"
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-4"
      >
        {t("homeSeeNumbers")}
        <ArrowRight className="size-4" aria-hidden />
      </Link>

      {metrics.alerts.length > 0 && (
        <section className="mt-10 sm:mt-14">
          <h2 className="font-display text-xl">{t("needToKnow")}</h2>
          <div className="mt-4">
            <AlertList dataset={dataset} metrics={metrics} limit={3} />
          </div>
        </section>
      )}
    </main>
  );
}
