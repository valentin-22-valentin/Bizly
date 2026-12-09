import { formatMoney, useLang, useT } from "@/shared/i18n";
import type { ChartId } from "../facts";
import type { Metrics } from "../metrics";
import { S } from "../strings";
import type { Dataset } from "../types";
import { CashChart, SalesChart } from "./Charts";

/** The small chart shown inside an answer. Renders nothing when the file lacks the data for it. */
export function MiniChart({ chart, dataset: d, metrics: m }: { chart: ChartId; dataset: Dataset; metrics: Metrics }) {
  const t = useT(S);
  const lang = useLang();
  const money = (v: number) => formatMoney(v, lang, d.currency);

  if (chart === "sales") {
    if (!m.monthly.length) return null;
    return (
      <Frame title={t("chartSales")}>
        <SalesChart monthly={m.monthly} compact />
        <div className="mt-1 flex gap-4 text-sm">
          <Swatch className="bg-chart-1" label={t("sales")} />
          <Swatch className="border border-foreground bg-chart-2" label={t("spending")} />
        </div>
      </Frame>
    );
  }
  if (chart === "cash") {
    if (!d.cash.length) return null;
    return (
      <Frame title={t("chartCash")}>
        <CashChart cash={d.cash} compact />
      </Frame>
    );
  }
  if (chart === "forecast") {
    const ahead = m.forecast.flatMap((f) => (f.closing != null ? [{ month: f.month, closing: f.closing }] : []));
    if (!d.cash.length || !ahead.length) return m.monthly.length ? <MiniChart chart="sales" dataset={d} metrics={m} /> : null;
    return (
      <Frame title={t("expectedBank")}>
        <CashChart cash={[...d.cash.slice(-6), ...ahead]} compact />
      </Frame>
    );
  }
  const rows =
    chart === "costs"
      ? [{ label: t("goods"), value: m.cogs }, ...m.categories.map((c) => ({ label: c.label, value: c.total }))]
      : m.clients.map((c) => ({ label: c.name, value: c.balance }));
  const top = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const biggest = top[0]?.value;
  if (!biggest) return null;
  return (
    <Frame title={chart === "costs" ? t("whereMoneyGoes") : t("toCollect")}>
      <ul className="space-y-2.5">
        {top.map((r) => (
          <li key={r.label}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 text-[0.95rem]">
              <span className="truncate">{r.label}</span>
              <span className="font-semibold tabular-nums">{money(r.value)}</span>
            </div>
            <div className="mt-1 h-2.5 rounded-sm bg-muted">
              <div
                className="h-2.5 rounded-sm border border-foreground bg-brand"
                style={{ width: `${Math.max(3, (r.value / biggest) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="mt-4 rounded-md bg-panel p-3.5">
      <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
      {children}
    </figure>
  );
}

function Swatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-3 rounded-sm ${className}`} aria-hidden />
      {label}
    </span>
  );
}
