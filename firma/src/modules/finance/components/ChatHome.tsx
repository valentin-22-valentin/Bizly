import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUp, Check, Copy, Download, Lock, MessageCircle, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { api, ApiError } from "@/shared/api";
import { downloadBlob } from "@/shared/download";
import { formatMoney, formatNumber, formatPct, pick, useLang, useT } from "@/shared/i18n";
import { assistant } from "../assistant";
import { formatPeriod, matchQuick, QUICK_IDS, quickAnswer, type QuickId } from "../answers";
import { detailForAnswer, detailForFact, type DetailId } from "../details";
import { buildFacts, type ChartId, type Fact } from "../facts";
import { changeSummary } from "../insights";
import type { Metrics } from "../metrics";
import { buildAiContext, partnerNames, Pseudonymizer } from "../privacy";
import { chatStore, clearChat, type ChatEntry } from "../store";
import { S } from "../strings";
import type { Dataset } from "../types";
import { MiniChart } from "./MiniChart";

const MAX_QUESTION = 800; // the same as LONGEST in raza/assistant.py
/** How many suggestion cards fit the panel before the first question. */
const CARDS = 4;
const ERR = {
  network: "errNetwork",
  no_ai: "errNoAi",
  ai_busy: "errBusy",
  chat_limit: "errLimit",
  chat_fast: "errFast",
  chat_paused: "errPaused",
} as const;
/** Trying again at once would not help. */
const FINAL = new Set(["no_ai", "chat_limit", "chat_paused"]);
const newId = () => crypto.randomUUID();

/** The conversation shown inside the floating assistant. */
export function ChatHome({ dataset, metrics }: { dataset: Dataset; metrics: Metrics }) {
  const t = useT(S);
  const lang = useLang();
  const chat = chatStore.use();
  const { open, ask: pending } = assistant.use();
  const q = pending?.q;
  const quick = pending?.quick;

  const [input, setInput] = useState(q ?? "");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  // With a keyboard at hand the cursor is already in the question box; phones keep their keyboard closed.
  useEffect(() => {
    if (!open) return;
    end.current?.scrollIntoView({ block: "end" });
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus({ preventScroll: true });
  }, [open]);
  const seen = useRef(chat.length);

  useEffect(() => {
    if (!q) return;
    setInput(q);
    assistant.clearAsk();
  }, [q]);

  const pz = useMemo(() => new Pseudonymizer(partnerNames(dataset)), [dataset]);
  const context = useMemo(() => buildAiContext(dataset, metrics, pz), [dataset, metrics, pz]);
  const facts = useMemo(() => buildFacts(dataset, metrics), [dataset, metrics]);
  const changes = useMemo(() => changeSummary(dataset, metrics), [dataset, metrics]);

  // Keep the newest message in view, but leave the page at the top when it first opens.
  useEffect(() => {
    if (chat.length > seen.current || busy) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    seen.current = chat.length;
  }, [chat.length, busy]);

  function askQuick(id: QuickId, asked?: string) {
    if (busy) return;
    const answer = quickAnswer(id, dataset, metrics, facts, changes, lang);
    chatStore.set((c) => [
      ...c,
      { id: newId(), role: "user", content: asked ?? t(`qk_${id}`) },
      { id: newId(), role: "assistant", ...answer },
    ]);
  }

  // "Ask about this" from another screen: answer at once, then clean the address.
  const ranQuick = useRef<QuickId | null>(null);
  useEffect(() => {
    if (!quick) {
      ranQuick.current = null;
      return;
    }
    if (ranQuick.current === quick) return;
    ranQuick.current = quick;
    askQuick(quick);
    assistant.clearAsk();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick]);

  async function ask(question: string, report = false) {
    const text = question.trim().slice(0, MAX_QUESTION);
    if (!text || busy) return;
    chatStore.set((c) => [...c, { id: newId(), role: "user", content: text }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const answer = (entry: Omit<ChatEntry, "id" | "role">) => chatStore.set((c) => [...c, { id: newId(), role: "assistant", ...entry }]);
    try {
      const said = await api<{ text: string; facts: string[]; chart: ChartId | null; refused: boolean }>(
        "/api/assistant",
        "POST",
        { ...(report ? { report } : { question: pz.encode(text) }), figures: context, lang },
        controller.signal,
      );
      answer({ content: pz.decode(said.text), facts: said.facts, refused: said.refused, ...(said.chart ? { chart: said.chart } : {}) });
    } catch (e) {
      if (e instanceof DOMException) return; // stopped
      const code = e instanceof ApiError ? e.code : "unknown";
      // The common questions are still answered, from the figures themselves.
      const local = report || !["network", "no_ai", "ai_busy", "chat_limit"].includes(code) ? null : matchQuick(text);
      if (local) answer(quickAnswer(local, dataset, metrics, facts, changes, lang));
      else answer({ content: "", error: code });
    } finally {
      abort.current = null;
      setBusy(false);
    }
  }

  const lastUser = [...chat].reverse().find((m) => m.role === "user");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-5" aria-live="polite">
        {chat.length === 0 && !busy && (
          <div className="flex flex-col items-center pt-3 text-center">
            <AssistantMark className="size-12 [&_svg]:size-6" />
            <h2 className="font-display mt-3 text-xl">{t("chatGreeting")}</h2>
            <p className="mt-1.5 max-w-md text-muted-foreground">{t("chatGreetingHint")}</p>
            <div role="group" aria-label={t("suggested")} className="mt-5 grid w-full gap-2 text-left">
              {QUICK_IDS.slice(0, CARDS).map((id) => (
                <button key={id} type="button" onClick={() => askQuick(id)} className={suggestion}>
                  <span className="min-w-0">{t(`qk_${id}`)}</span>
                  <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
                </button>
              ))}
            </div>
          </div>
        )}
        {chat.map((m) => (
          <Message
            key={m.id}
            entry={m}
            facts={facts}
            dataset={dataset}
            metrics={metrics}
            onRetry={lastUser && !busy ? () => void ask(lastUser.content, lastUser.content === t("fullReport")) : undefined}
          />
        ))}
        {busy && (
          <Bubble>
            <p className="flex h-7 items-center gap-1.5" role="status" aria-label={t("thinking")}>
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  className="size-2 animate-bounce rounded-full bg-muted-foreground"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </p>
          </Bubble>
        )}
        {chat.length > 0 && !busy && (
          <Button variant="ghost" size="sm" className="no-print" onClick={() => void clearChat().catch(() => {})}>
            {t("newChat")}
          </Button>
        )}
        <div ref={end} />
      </div>

      <div className="relative px-4 pt-2 pb-3">
        <div className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-linear-to-t from-background to-transparent" aria-hidden />
        {/* Before the first question the cards above carry the first suggestions; the rest stay here. */}
        <div
          role="group"
          aria-label={t("suggested")}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]"
        >
          {(chat.length === 0 ? QUICK_IDS.slice(CARDS) : QUICK_IDS).map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() => askQuick(id)}
              className="min-h-10 shrink-0 rounded-lg border border-border bg-background px-3.5 text-sm font-medium whitespace-nowrap hover:border-foreground disabled:opacity-50"
            >
              {t(`qk_${id}`)}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => void ask(t("fullReport"), true)}
            className="min-h-10 shrink-0 rounded-lg border border-border bg-muted px-3.5 text-sm font-medium whitespace-nowrap hover:border-foreground disabled:opacity-50"
          >
            {t("qk_report")}
          </button>
        </div>
        <form
          className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 rounded-lg border-2 border-foreground bg-background p-1.5 pl-3.5 focus-within:shadow-[0_0_0_3px_var(--brand)]"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <Textarea
            ref={box}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_QUESTION))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(input);
              }
            }}
            rows={1}
            placeholder={t("askPlaceholder")}
            aria-label={t("askLabel")}
            className="max-h-32 min-h-10 resize-none border-0 px-0 py-2 text-base shadow-none focus-visible:ring-0 md:text-base"
          />
          {busy ? (
            <Button type="button" size="icon" variant="strong" className="size-10" onClick={() => abort.current?.abort()}>
              <Square aria-hidden />
              <span className="sr-only">{t("stop")}</span>
            </Button>
          ) : (
            <Button type="submit" size="icon" className="size-10 bg-foreground text-brand hover:bg-foreground/85 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 [&_svg]:size-5" disabled={!input.trim()}>
              <ArrowUp aria-hidden />
              <span className="sr-only">{t("send")}</span>
            </Button>
          )}
        </form>
        <p className="mt-2.5 flex items-start justify-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>
            {t("whatAssistantSees")}{" "}
            <Dialog>
              <DialogTrigger className="font-semibold text-foreground underline underline-offset-4">
                {t("seeWhatIsSent")}
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{t("sentTitle")}</DialogTitle>
                  <DialogDescription>{t("sentBody")}</DialogDescription>
                </DialogHeader>
                {pz.table().length > 0 && (
                  <div>
                    <p className="mb-2 font-semibold">{t("codesTitle")}</p>
                    <ul className="space-y-1 text-sm">
                      {pz.table().map((row) => (
                        <li key={row.code} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                          <span className="truncate">{row.real}</span>
                          <code className="rounded-sm bg-muted px-1.5">{row.code}</code>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs">
                  {JSON.stringify(context, null, 2)}
                </pre>
              </DialogContent>
            </Dialog>
          </span>
        </p>
      </div>
    </div>
  );
}

const suggestion =
  "grid min-h-13 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-input bg-card px-4 py-3 " +
  "text-left font-medium hover:border-foreground hover:bg-muted";

export function AssistantMark({ className }: { className?: string }) {
  return (
    <span
      className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand text-foreground [&_svg]:size-4", className)}
      aria-hidden
    >
      <MessageCircle />
    </span>
  );
}

/** An answer from the assistant: its name on top, then plain text the way a person would write back. */
function Bubble({ children }: { children: React.ReactNode }) {
  const t = useT(S);
  return (
    <div className="min-w-0">
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <AssistantMark />
        {t("assistantName")}
      </p>
      {children}
    </div>
  );
}

function DetailLink({ to }: { to: DetailId }) {
  const t = useT(S);
  return (
    <Link
      to="/cifre"
      search={{ d: to }}
      onClick={assistant.closeOnPhone}
      className="no-print mt-2 inline-flex min-h-11 items-center gap-1.5 font-semibold underline underline-offset-4"
    >
      {t("seeDetail")}
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  );
}

function Answer({ text }: { text: string }) {
  return (
    <div className="answer">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // The answers have neither links nor pictures (raza/guard.py); if one gets here anyway, it does nothing.
          a: ({ children }) => <>{children}</>,
          img: () => null,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function Sources({ ids, facts, dataset }: { ids: string[]; facts: Fact[]; dataset: Dataset }) {
  const t = useT(S);
  const lang = useLang();
  const rows = ids.flatMap((id) => facts.find((f) => f.id === id) ?? []);
  const value = (f: Fact) =>
    f.unit === "money"
      ? formatMoney(f.value, lang, dataset.currency)
      : f.unit === "days"
        ? t("days", { n: Math.round(f.value) })
        : f.unit === "pct"
          ? formatPct(f.value, lang)
          : `${formatNumber(f.value, lang)}/100`;
  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <p className="font-semibold">{t("srcTitle")}</p>
      {rows.length > 0 && (
        <ul className="mt-2 space-y-2">
          {rows.map((f) => (
            <li key={f.id}>
              <Link to="/cifre" search={{ d: detailForFact(f.id) }} onClick={assistant.closeOnPhone} className="block rounded-sm hover:bg-accent">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                <span className="min-w-0">
                  {pick(f.label, lang)}
                  {f.partner ? ` ${f.partner}` : ""}
                </span>
                <span className="font-semibold tabular-nums">{value(f)}</span>
              </div>
              <p className="text-muted-foreground">
                {[
                  t(`k_${f.sheet}`),
                  f.account ? t("srcAccount", { account: f.account }) : null,
                  formatPeriod(f.from, f.to, lang),
                  f.computed ? t("srcComputed") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className={cn("break-words text-muted-foreground", rows.length > 0 && "mt-2")}>
        {t("srcFile", { file: dataset.fileName })}
        {dataset.period ? ` · ${dataset.period}` : ""}
      </p>
    </div>
  );
}

function Message({
  entry,
  facts,
  dataset,
  metrics,
  onRetry,
}: {
  entry: ChatEntry;
  facts: Fact[];
  dataset: Dataset;
  metrics: Metrics;
  onRetry: (() => void) | undefined;
}) {
  const t = useT(S);
  const [copied, setCopied] = useState(false);
  if (entry.role === "user") {
    return (
      <div className="ml-auto w-fit max-w-[85%] rounded-lg bg-foreground px-4 py-2.5 text-background">
        <p className="whitespace-pre-wrap">{entry.content}</p>
      </div>
    );
  }
  const errorKey = entry.error ? (ERR[entry.error as keyof typeof ERR] ?? "errOther") : null;
  const detail = detailForAnswer(entry);
  return (
    <Bubble>
      {entry.content && <Answer text={entry.content} />}
      {entry.content && entry.chart && <MiniChart chart={entry.chart} dataset={dataset} metrics={metrics} />}
      {entry.content && detail && <DetailLink to={detail} />}
      {entry.content && !!entry.facts?.length && <Sources ids={entry.facts} facts={facts} dataset={dataset} />}
      {errorKey && (
        <div
          role="alert"
          className={cn(
            "rounded-lg border p-3",
            entry.content && "mt-3",
            "border-input bg-muted",
          )}
        >
          <p className="font-medium">{t(errorKey)}</p>
          {onRetry && entry.error && !FINAL.has(entry.error) && (
            <Button variant="strong" size="sm" className="mt-2" onClick={onRetry}>
              {t("retry")}
            </Button>
          )}
        </div>
      )}
      {entry.content && !entry.refused && (
        <div className="no-print mt-3 flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard.writeText(entry.content).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? t("copied") : t("copy")}
          </Button>
          {entry.content.length > 600 && (
            <Button variant="outline" size="sm" onClick={() => downloadBlob(new Blob([entry.content], { type: "text/markdown;charset=utf-8" }), "raport-firma.md")}>
              <Download aria-hidden />
              {t("download")}
            </Button>
          )}
        </div>
      )}
    </Bubble>
  );
}
