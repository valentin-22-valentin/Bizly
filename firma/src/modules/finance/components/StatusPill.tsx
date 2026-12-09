import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { healthScore, type HealthScore } from "../insights";
import { useFinance } from "../store";
import { S } from "../strings";

export const BAND = {
  good: { dot: "bg-good", text: "text-good", label: "pillGood" },
  watch: { dot: "bg-warn", text: "text-warn", label: "pillWatch" },
  bad: { dot: "bg-bad", text: "text-bad", label: "pillBad" },
} as const;

/**
 * The header of every section: which business and period this is, whether it is the example,
 * and its one-line state. The state opens the score's detail.
 */
export function StatusPill() {
  const t = useT(S);
  const hydrated = useHydrated();
  const { dataset, metrics } = useFinance();
  const health = useMemo(() => (metrics ? healthScore(metrics) : null), [metrics]);
  if (!hydrated || !health || !dataset) return null;
  const tone = BAND[health.band];
  const demo = dataset.example;
  return (
    <div className="grid gap-3 border-b border-border pb-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="grid grid-cols-[minmax(0,auto)_auto] items-center justify-start gap-2">
          <span className="truncate font-semibold">{dataset.company ?? t("yourCompany")}</span>
          {demo && (
            <span className="rounded-sm bg-foreground px-1.5 py-0.5 text-xs font-semibold text-background">
              {t("previewTag")}
            </span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {dataset.period}
          {demo && (
            <>
              {dataset.period ? " · " : ""}
              <Link to="/date" hash="incarca" className="font-semibold text-foreground underline underline-offset-4">
                {t("demoBannerCta")}
              </Link>
            </>
          )}
        </p>
      </div>
      <Link
        to="/cifre"
        search={{ d: "scor" }}
        className="grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border border-border bg-card px-3.5 py-2 text-[0.95rem] font-semibold hover:border-foreground sm:min-h-10"
      >
        <span className={cn("size-2.5 rounded-full", tone.dot)} aria-hidden />
        <span className="grid min-w-0 grid-cols-[minmax(0,auto)_auto] justify-start gap-1.5">
          <span className="truncate">{t(tone.label)}</span>
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">{health.score}/100</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
    </div>
  );
}

export function ScoreRing({ health }: { health: HealthScore }) {
  const r = 42;
  const around = 2 * Math.PI * r;
  return (
    <div className={cn("relative size-28 shrink-0", BAND[health.band].text)}>
      <svg viewBox="0 0 100 100" className="size-28 -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="var(--background)" stroke="var(--border)" strokeWidth="10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${(health.score / 100) * around} ${around}`}
        />
      </svg>
      <span className="font-display absolute inset-0 flex items-center justify-center text-3xl text-foreground">
        {health.score}
      </span>
    </div>
  );
}
