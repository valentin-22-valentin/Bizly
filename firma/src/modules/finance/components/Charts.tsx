import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatMonth, formatNumber, useLang, useT } from "@/shared/i18n";
import type { Metrics } from "../metrics";
import { S } from "../strings";
import type { CashMonth } from "../types";

const axis = { fontSize: 12, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  border: "2px solid var(--foreground)",
  borderRadius: 6,
  background: "var(--background)",
  fontSize: 14,
};

function useAxis() {
  const lang = useLang();
  return {
    lang,
    month: (m: string) => formatMonth(m, lang, true),
    short: (v: number) =>
      Math.abs(v) >= 1000 ? `${formatNumber(v / 1000, lang)}k` : formatNumber(v, lang),
    money: (v: unknown) => formatMoney(Number(v), lang),
  };
}

export function SalesChart({ monthly, compact = false }: { monthly: Metrics["monthly"]; compact?: boolean }) {
  const t = useT(S);
  const a = useAxis();
  return (
    <div className={compact ? "h-44 w-full" : "h-64 w-full"}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={monthly} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="month" tickFormatter={a.month} tick={axis} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={a.short} tick={axis} tickLine={false} axisLine={false} width={44} />
          <Tooltip
            cursor={{ fill: "var(--muted)" }}
            contentStyle={tooltipStyle}
            labelFormatter={(m) => formatMonth(String(m), a.lang)}
            formatter={(v, name) => [a.money(v), name]}
          />
          <Bar isAnimationActive={false} dataKey="revenue" name={t("sales")} fill="var(--chart-1)" radius={[2, 2, 0, 0]} />
          <Bar
            isAnimationActive={false}
            dataKey="costs"
            name={t("spending")}
            fill="var(--chart-2)"
            stroke="var(--foreground)"
            strokeWidth={1}
            radius={[2, 2, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CashChart({
  cash,
  compact = false,
  label,
}: {
  cash: Pick<CashMonth, "month" | "closing">[];
  compact?: boolean;
  /** What the line shows; money in the bank unless said otherwise. */
  label?: string;
}) {
  const t = useT(S);
  const a = useAxis();
  return (
    <div className={compact ? "h-44 w-full" : "h-56 w-full"}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={cash} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="month" tickFormatter={a.month} tick={axis} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={a.short} tick={axis} tickLine={false} axisLine={false} width={48} />
          <ReferenceLine y={0} stroke="var(--bad)" strokeWidth={2} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(m) => formatMonth(String(m), a.lang)}
            formatter={(v) => [a.money(v), label ?? t("inBank")]}
          />
          <Line
            isAnimationActive={false}
            type="monotone"
            dataKey="closing"
            stroke="var(--chart-1)"
            strokeWidth={3}
            dot={{ r: 4, fill: "var(--chart-2)", stroke: "var(--foreground)", strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
