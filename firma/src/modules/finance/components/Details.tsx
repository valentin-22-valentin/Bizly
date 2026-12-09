import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney, formatMonth, formatNumber, formatPct, useLang, useT } from "@/shared/i18n";
import type { Metrics } from "../metrics";
import { norm } from "../parse/workbook";
import { S } from "../strings";
import type { Dataset } from "../types";
import { CashChart, SalesChart } from "./Charts";
import { DataTable, Signed, Tile } from "./common";

export interface TabProps {
  d: Dataset;
  m: Metrics;
}

function useMoney(d: Dataset) {
  const lang = useLang();
  return {
    lang,
    money: (v: number) => formatMoney(v, lang, d.currency),
    month: (v: string) => formatMonth(v, lang),
  };
}

const Lead = ({ children }: { children: React.ReactNode }) => <p className="max-w-3xl text-lg">{children}</p>;
const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="font-display text-xl">{children}</h2>;

export function SalesDetail({ d, m }: TabProps) {
  const t = useT(S);
  const { money, month } = useMoney(d);
  return (
    <>
      <div className="space-y-2">
        <Lead>{t("salesIntro", { revenue: money(m.revenue), avg: money(m.avgMonthlyRevenue) })}</Lead>
        {m.bestMonth && m.worstMonth && m.monthly.length > 1 && (
          <Lead>{t("bestWorst", { best: month(m.bestMonth.month), worst: month(m.worstMonth.month) })}</Lead>
        )}
      </div>
      <SalesChart monthly={m.monthly} />
      <DataTable
        head={[t("month"), t("sales"), t("spending")]}
        rows={m.monthly.map((p) => [month(p.month), money(p.revenue), money(p.costs)])}
        foot={[t("total"), money(m.revenue), money(m.cogs + m.opex)]}
      />
    </>
  );
}

export function CostsDetail({ d, m }: TabProps) {
  const t = useT(S);
  const { lang, money, month } = useMoney(d);
  return (
    <>
      <Lead>{t("costsIntro", { cogs: money(m.cogs), opex: money(m.opex) })}</Lead>
      <DataTable
        head={[t("category"), t("total"), t("shareOfSales")]}
        rows={[
          [t("goods"), money(m.cogs), formatPct(m.revenue ? (m.cogs / m.revenue) * 100 : 0, lang)],
          ...m.categories.map((c) => [c.label, money(c.total), formatPct(c.share, lang)]),
        ]}
      />
      <H2>{t("unusualTitle")}</H2>
      {m.unusual.length === 0 ? (
        <p className="text-muted-foreground">{t("unusualNone")}</p>
      ) : (
        <DataTable
          head={[t("category"), t("month"), t("paid"), t("usually"), ""]}
          rows={m.unusual.map((u) => [
            u.label,
            month(u.month),
            money(u.value),
            money(u.usual),
            <span key="p" className="font-semibold text-warn">{`+${formatPct(u.pct, lang)}`}</span>,
          ])}
        />
      )}
    </>
  );
}

export function ProfitDetail({ d, m }: TabProps) {
  const t = useT(S);
  const { lang, money, month } = useMoney(d);
  return (
    <>
      <div className="space-y-2">
        <Lead>{t("profitIntro", { revenue: money(m.revenue), cogs: money(m.cogs), opex: money(m.opex) })}</Lead>
        <Lead>{t("marginLine", { pct: formatPct(m.grossMarginPct, lang) })}</Lead>
      </div>
      <CashChart cash={m.monthly.map((p) => ({ month: p.month, closing: p.result }))} label={t("left")} />
      <DataTable
        head={[t("month"), t("sales"), t("goodsCost"), t("otherCosts"), t("left")]}
        rows={m.monthly.map((p) => [
          month(p.month),
          money(p.revenue),
          money(p.cogs),
          money(p.opex),
          <Signed key="r" value={p.result} text={money(p.result)} />,
        ])}
        foot={[
          t("total"),
          money(m.revenue),
          money(m.cogs),
          money(m.opex),
          <Signed key="r" value={m.result} text={money(m.result)} />,
        ]}
      />
    </>
  );
}

export function CashDetail({ d, m }: TabProps) {
  const t = useT(S);
  const { money, month } = useMoney(d);
  if (!m.cash) return <p className="text-lg text-muted-foreground">{t("noCash")}</p>;
  return (
    <>
      <div className="space-y-2">
        <Lead>{t("cashIntro", { inn: money(m.cash.totalIn), out: money(m.cash.totalOut) })}</Lead>
        {m.cash.negativeMonths > 0 && (
          <Lead>
            <span className="font-bold text-bad">{t("cashNegMonths", { n: m.cash.negativeMonths })}</span>
          </Lead>
        )}
      </div>
      <CashChart cash={d.cash} />
      <DataTable
        head={[t("month"), t("moneyIn"), t("moneyOut"), t("difference"), t("atMonthEnd")]}
        rows={d.cash.map((c) => [
          month(c.month),
          money(c.inflows),
          money(Object.values(c.outflows).reduce((a, b) => a + b, 0)),
          <Signed key="n" value={c.net} text={money(c.net)} />,
          <Signed key="c" value={c.closing} text={money(c.closing)} />,
        ])}
      />
    </>
  );
}

export function OwedDetail({ d, m, side }: TabProps & { side: "clients" | "suppliers" }) {
  const t = useT(S);
  const { money } = useMoney(d);
  const days = (v: number | null) => (v == null ? "" : String(Math.round(v)));
  const p = m.position;
  const list = side === "clients" ? m.clients : m.suppliers;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {side === "clients" ? (
          <Tile
            label={t("toCollect")}
            value={p.receivables == null ? t("unknown") : money(p.receivables)}
            {...(m.collectionDays != null ? { hint: t("toCollectHint", { days: days(m.collectionDays) }) } : {})}
          />
        ) : (
          <>
            <Tile
              label={t("toPay")}
              value={p.payables == null ? t("unknown") : money(p.payables)}
              {...(m.paymentDays != null ? { hint: t("toPayHint", { days: days(m.paymentDays) }) } : {})}
            />
            <Tile
              label={t("stock")}
              value={p.inventory == null ? t("unknown") : money(p.inventory)}
              {...(m.inventoryDays != null ? { hint: t("stockHint", { days: days(m.inventoryDays) }) } : {})}
            />
          </>
        )}
      </div>
      {list.length > 0 && (
        <>
          <H2>{t(side)}</H2>
          <DataTable
            head={[t("name"), t("invoiced"), t("settled"), t("remaining")]}
            rows={list.map((x) => [x.name, money(x.invoiced), money(x.settled), money(x.balance)])}
          />
        </>
      )}
      {side === "suppliers" && d.balance.length > 0 && (
        <>
          <H2>{t("ownsOwes")}</H2>
          <DataTable
            head={[t("item"), t("value")]}
            rows={d.balance.map((b) => [b.label, <Signed key="v" value={b.value} text={money(b.value)} />])}
          />
        </>
      )}
    </>
  );
}

export function NextDetail({ d, m }: TabProps) {
  const t = useT(S);
  const { money, month } = useMoney(d);
  if (m.forecast.length === 0) return <p className="text-lg text-muted-foreground">{t("noForecast")}</p>;
  const hasCash = m.forecast.some((f) => f.closing != null);
  return (
    <>
      <Lead>{t("nextIntro")}</Lead>
      <DataTable
        head={[t("month"), t("expectedSales"), t("expectedLeft"), ...(hasCash ? [t("expectedBank")] : [])]}
        rows={m.forecast.map((f) => [
          month(f.month),
          money(f.revenue),
          <Signed key="r" value={f.result} text={money(f.result)} />,
          ...(hasCash ? [<Signed key="c" value={f.closing ?? 0} text={money(f.closing ?? 0)} />] : []),
        ])}
      />
      {m.breakEvenMonthlyRevenue != null && (
        <div className="rounded-md border border-border bg-brand-soft p-5 text-lg">
          {t(m.avgMonthlyRevenue < m.breakEvenMonthlyRevenue ? "breakEvenLine" : "breakEvenOk", {
            need: money(m.breakEvenMonthlyRevenue),
            have: money(m.avgMonthlyRevenue),
          })}
        </div>
      )}
    </>
  );
}

const PAGE = 50;

export function EntriesDetail({ d }: { d: Dataset }) {
  const t = useT(S);
  const { lang, money } = useMoney(d);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const q = norm(query);
    if (!q) return d.journal;
    return d.journal.filter((l) =>
      norm(`${l.date} ${l.docType} ${l.description} ${l.partner ?? ""} ${l.account}`).includes(q),
    );
  }, [d.journal, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const rows = filtered.slice(current * PAGE, current * PAGE + PAGE);
  return (
    <>
      <div className="relative max-w-md">
        <Search className="absolute top-1/2 left-3 size-5 -translate-y-1/2" aria-hidden />
        <Input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value.slice(0, 100));
            setPage(0);
          }}
          placeholder={t("searchEntries")}
          aria-label={t("searchEntries")}
          className="h-12 border border-input pl-10 text-base"
        />
      </div>
      <p className="text-muted-foreground">{t("entriesCount", { n: formatNumber(filtered.length, lang) })}</p>
      {rows.length === 0 ? (
        <p>{t("noEntries")}</p>
      ) : (
        <DataTable
          head={[t("date"), t("document"), t("description"), t("partner"), t("account"), t("amount"), ""]}
          rows={rows.map((l) => [
            l.date.split("-").reverse().join("."),
            l.docType,
            l.description,
            l.partner ?? "–",
            l.account,
            money(l.amount),
            l.side === "D" ? "Debit" : "Credit",
          ])}
        />
      )}
      {pages > 1 && (
        <div className="flex items-center gap-3">
          <Button variant="strong" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t("prev")}
          </Button>
          <span className="text-sm">{t("pageOf", { p: current + 1, n: pages })}</span>
          <Button variant="strong" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            {t("next")}
          </Button>
        </div>
      )}
    </>
  );
}
