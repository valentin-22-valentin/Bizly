import { MessageCircle, X } from "lucide-react";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/shared/i18n";
import { useHydrated } from "@/shared/persist";
import { assistant } from "../assistant";
import { useFinance } from "../store";
import { S } from "../strings";
import { ChatHome } from "./ChatHome";

/**
 * The assistant on every screen: a round button in the bottom right corner that opens the conversation
 * (full-screen on phones, a floating panel on larger screens). It stays mounted so an answer keeps arriving while closed.
 */
export function AssistantLauncher() {
  const t = useT(S);
  const hydrated = useHydrated();
  const { dataset, metrics } = useFinance();
  const { open } = assistant.use();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") assistant.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!hydrated || !dataset || !metrics) return null;
  return (
    <>
      <section
        role="dialog"
        aria-label={t("assistantName")}
        className={cn(
          "no-print fixed inset-0 z-50 flex-col bg-background sm:inset-auto sm:right-6 sm:bottom-[calc(var(--tabs,0px)+6rem)] sm:h-[min(42rem,calc(100dvh-var(--tabs,0px)-10.5rem))] sm:w-[27rem] sm:overflow-hidden sm:rounded-lg sm:border-2 sm:border-foreground sm:shadow-2xl",
          open ? "flex" : "hidden",
        )}
      >
        <header className="grid bg-brand grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 py-2 pr-2 pl-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-brand" aria-hidden>
            <MessageCircle className="size-4" />
          </span>
          <p className="truncate font-semibold">{t("assistantName")}</p>
          <button
            type="button"
            onClick={assistant.close}
            aria-label={t("closeAssistant")}
            className="flex size-11 items-center justify-center rounded-full hover:bg-foreground/10"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1">
          <ChatHome dataset={dataset} metrics={metrics} />
        </div>
      </section>
      <button
        type="button"
        onClick={assistant.toggle}
        aria-label={t(open ? "closeAssistant" : "openAssistant")}
        aria-expanded={open}
        className="no-print fixed right-4 bottom-[calc(var(--tabs,0px)+1rem)] z-40 flex size-14 items-center justify-center rounded-full bg-foreground text-brand shadow-lg shadow-foreground/25 hover:bg-foreground/85 sm:right-6 sm:bottom-[calc(var(--tabs,0px)+1.5rem)]"
      >
        {open ? <X className="size-6" aria-hidden /> : <MessageCircle className="size-6" aria-hidden />}
      </button>
    </>
  );
}
