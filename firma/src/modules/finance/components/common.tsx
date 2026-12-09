import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/shared/i18n";
import { S } from "../strings";

export function NeedData() {
  const t = useT(S);
  return (
    <main className="mx-auto max-w-xl px-5 py-16 text-center">
      <h1 className="font-display text-3xl">{t("noDataTitle")}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{t("noDataBody")}</p>
      <Button asChild size="xl" className="mt-8">
        <Link to="/">{t("goUpload")}</Link>
      </Button>
    </main>
  );
}

export function Loading() {
  return <div className="min-h-[60vh]" aria-busy="true" />;
}

export function Tile({
  label,
  value,
  hint,
  tone = "plain",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "plain" | "good" | "bad";
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl",
          tone === "good" && "text-good",
          tone === "bad" && "text-bad",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function DataTable({ head, rows, foot }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-[0.92rem]">
        <thead>
          <tr className="border-b border-border bg-muted/60 text-left text-sm text-muted-foreground">
            {head.map((h, i) => (
              <th key={i} className={cn("px-3 py-2.5 font-semibold whitespace-nowrap", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {r.map((c, j) => (
                <td key={j} className={cn("px-3 py-2.5 whitespace-nowrap", j > 0 && "text-right tabular-nums")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className="border-t border-border bg-muted/60 font-bold">
              {foot.map((c, j) => (
                <td key={j} className={cn("px-3 py-2.5 whitespace-nowrap", j > 0 && "text-right tabular-nums")}>
                  {c}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function Signed({ value, text }: { value: number; text: string }) {
  return <span className={value < 0 ? "font-semibold text-bad" : undefined}>{text}</span>;
}
