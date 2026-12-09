import { AlertTriangle, ArrowRight, CheckCircle2, Info, XCircle } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/shared/i18n";
import { alertText } from "../alertText";
import { assistant } from "../assistant";
import type { Metrics, Severity } from "../metrics";
import { S } from "../strings";
import type { Dataset } from "../types";

const TONE: Record<Severity, { icon: typeof Info; color: string }> = {
  high: { icon: XCircle, color: "text-bad" },
  medium: { icon: AlertTriangle, color: "text-warn" },
  low: { icon: Info, color: "text-muted-foreground" },
  good: { icon: CheckCircle2, color: "text-good" },
};

/** "What you need to know": each point can be taken straight to the conversation. */
export function AlertList({ dataset, metrics: m, limit }: { dataset: Dataset; metrics: Metrics; limit?: number }) {
  const t = useT(S);
  const lang = useLang();
  const [all, setAll] = useState(false);
  const shown = limit && !all ? m.alerts.slice(0, limit) : m.alerts;
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <ul className="divide-y divide-border">
        {shown.map((alert, i) => {
          const text = alertText(alert, lang, dataset.currency);
          const tone = TONE[alert.severity];
          const Icon = tone.icon;
          return (
            <li key={`${alert.id}-${i}`} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4">
              <Icon className={cn("mt-0.5 size-5", tone.color)} aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold">{text.title}</p>
                <p className="mt-0.5 text-[0.95rem] text-muted-foreground">{text.detail}</p>
                <button
                  type="button"
                  onClick={() => assistant.open({ q: text.question })}
                  className="mt-1.5 inline-flex min-h-9 items-center gap-1 text-sm font-semibold underline underline-offset-4"
                >
                  {t("askWhatToDo")}
                  <ArrowRight className="size-4" aria-hidden />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {limit != null && m.alerts.length > limit && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="min-h-11 w-full border-t border-border px-4 text-sm font-semibold hover:bg-accent"
        >
          {all ? t("showLess") : t("showAll", { n: m.alerts.length })}
        </button>
      )}
    </div>
  );
}
