import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  ClipboardList,
  Lock,
  MessageCircle,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney, useLang, useT } from "@/shared/i18n";
import { S } from "../strings";
import { Tile } from "./common";
import { UploadBox } from "./UploadBox";

/** First screen for someone with no data yet: shows what the product does before asking for a file. */
export function Welcome() {
  const t = useT(S);

  const benefits: [LucideIcon, string, string][] = [
    [ClipboardList, t("b1"), t("b1d")],
    [BellRing, t("b2"), t("b2d")],
    [MessageCircle, t("b3"), t("b3d")],
    [Lock, t("b4"), t("b4d")],
  ];
  const questions = [t("hq1"), t("hq2"), t("hq3"), t("hq4"), t("hq5"), t("hq6")];
  const steps = [
    [t("step1"), t("step1d")],
    [t("step2"), t("step2d")],
    [t("step3"), t("step3d")],
  ] as const;

  return (
    <main>
      <div className="grid lg:min-h-[calc(100vh-3.5rem)] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section className="flex flex-col justify-center px-5 py-10 sm:px-10 lg:py-14">
          <p className="max-w-lg font-semibold">
            <span className="bg-brand px-2 py-1 [box-decoration-break:clone]">{t("heroTag")}</span>
          </p>
          <h1 className="font-display mt-5 max-w-xl text-4xl sm:text-5xl">{t("heroTitle")}</h1>
          <p className="mt-5 max-w-lg text-lg text-muted-foreground sm:text-xl">{t("heroLead")}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button asChild size="xl">
              <a href="#incepe">
                {t("useMine")}
                <ArrowRight aria-hidden />
              </a>
            </Button>
          </div>
          <p className="mt-4 flex max-w-lg items-start gap-2 text-sm text-muted-foreground">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("heroNote")}</span>
          </p>
        </section>

        <section
          aria-label={t("previewTag")}
          className="flex items-center border-t border-border bg-panel px-5 py-10 sm:px-10 lg:border-t-0 lg:border-l lg:py-14"
        >
          <Preview />
        </section>
      </div>

      <section className="border-t border-border px-5 py-12 sm:px-10 lg:py-16">
        <h2 className="font-display text-3xl sm:text-4xl">{t("getTitle")}</h2>
        <ul className="mt-8 grid gap-x-8 gap-y-8 sm:grid-cols-2 xl:grid-cols-4">
          {benefits.map(([Icon, title, text]) => (
            <li key={title} className="border-t border-foreground pt-5">
              <Icon className="size-6" aria-hidden />
              <p className="mt-3 text-lg font-bold">{title}</p>
              <p className="mt-2 text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-border bg-brand-soft px-5 py-12 sm:px-10 lg:py-16">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <h2 className="font-display max-w-md text-3xl sm:text-4xl">{t("askTitle")}</h2>
            <p className="mt-3 max-w-md text-lg">{t("askLead")}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {questions.map((q) => (
              <li
                key={q}
                className="flex items-start gap-3 rounded-lg border border-border bg-background p-4 font-medium"
              >
                <MessageCircle className="mt-1 size-5 shrink-0" aria-hidden />
                <span className="min-w-0">{q}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="incepe" className="scroll-mt-14 border-t border-border px-5 py-12 sm:px-10 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <h2 className="font-display text-3xl sm:text-4xl">{t("startTitle")}</h2>
            <p className="mt-3 max-w-md text-lg text-muted-foreground">{t("startLead")}</p>
            <ol className="mt-7 max-w-md space-y-5">
              {steps.map(([title, text], i) => (
                <li key={title} className="flex items-start gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-foreground text-sm font-bold">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-lg font-bold">{title}</p>
                    <p className="text-muted-foreground">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="max-w-xl">
            <UploadBox />
          </div>
        </div>
      </section>
    </main>
  );
}

/** A made-up business, clearly labelled as an example, showing what the result looks like. */
function Preview() {
  const t = useT(S);
  const lang = useLang();
  const money = (v: number) => formatMoney(v, lang, "RON");
  return (
    <div className="mx-auto w-full max-w-xl rounded-xl border border-border bg-background p-5 shadow-xl shadow-foreground/5 sm:p-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="truncate text-muted-foreground">{t("previewName")}</p>
        <span className="rounded-sm bg-foreground px-2 py-0.5 text-sm font-semibold text-background">
          {t("previewTag")}
        </span>
      </div>
      <p className="font-display mt-1 text-2xl">{t("homeTitle")}</p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Tile label={t("sold")} value={money(412000)} />
        <Tile label={t("spent")} value={money(371500)} />
        <Tile label={t("leftProfit")} value={money(40500)} tone="good" />
        <Tile label={t("inBank")} value={money(28300)} />
      </div>

      <div className="mt-4 rounded-md border-l-4 border-warn bg-warn-soft p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0">
            <p className="font-bold">{t("a_receivables_slow_t")}</p>
            <p className="mt-0.5">{t("a_receivables_slow_d", { amount: money(64000), days: 52 })}</p>
          </div>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <p className="ml-auto w-fit max-w-[85%] rounded-md bg-foreground px-3.5 py-2.5 text-background">
          {t("previewQ")}
        </p>
        <p className="w-fit max-w-[92%] rounded-md bg-muted px-3.5 py-2.5">{t("previewA")}</p>
      </div>
    </div>
  );
}
