import { FileSpreadsheet, Loader2, Lock } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ApiError } from "@/shared/api";
import { useT } from "@/shared/i18n";
import { importFile } from "../importFile";
import { ImportError } from "../parse/readFile";
import { S } from "../strings";

const ERRORS = {
  too_big: "errTooBig",
  wrong_type: "errWrongType",
  unreadable: "errUnreadable",
  empty: "errEmpty",
} as const;

export function UploadBox({ compact = false }: { compact?: boolean }) {
  const t = useT(S);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      // The new figures start at the top of the screen, not where the upload box was.
      window.scrollTo({ top: 0 });
      toast.success(t("loaded"));
    } catch (e) {
      setError(t(e instanceof ImportError ? ERRORS[e.code] : e instanceof ApiError && e.code === "network" ? "errNetwork" : "errUnreadable"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const load = (getData: () => Promise<ArrayBuffer>, name: string) => run(() => importFile(getData, name));

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) void load(() => file.arrayBuffer(), file.name);
        }}
        className={cn(
          "rounded-lg border border-dashed border-input bg-muted/40 p-6 text-center transition-colors",
          compact ? "sm:p-8" : "sm:p-10",
          over && "bg-brand-soft",
        )}
      >
        <FileSpreadsheet className="mx-auto size-10" aria-hidden />
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xlsm,.xls"
          className="sr-only"
          aria-label={t("chooseFile")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(() => file.arrayBuffer(), file.name);
          }}
        />
        <Button
          type="button"
          size="xl"
          className="mt-4 w-full sm:w-auto"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {busy ? t("reading") : t("chooseFile")}
        </Button>
        <p className="mt-3 text-sm text-muted-foreground">{t("orDrop")}</p>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-bad bg-bad-soft p-4 font-medium">
          {error}
        </p>
      )}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t("privateNote")}</span>
        </p>
        <a href="/firma/model.xlsx" download className="text-sm font-semibold underline underline-offset-4">
          {t("model")}
        </a>
      </div>
    </div>
  );
}
