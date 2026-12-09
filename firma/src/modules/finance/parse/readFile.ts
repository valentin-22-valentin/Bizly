import type { Dataset, RawSheet } from "../types";
import { buildDataset, hasUsableData } from "./workbook";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export class ImportError extends Error {
  code: "too_big" | "wrong_type" | "unreadable" | "empty";
  constructor(code: ImportError["code"]) {
    super(code);
    this.code = code;
  }
}

/** Reads an Excel file inside the browser. */
export async function readWorkbook(data: ArrayBuffer, fileName: string): Promise<Dataset> {
  if (data.byteLength > MAX_FILE_BYTES) throw new ImportError("too_big");
  if (!/\.(xlsx|xlsm|xls)$/i.test(fileName)) throw new ImportError("wrong_type");
  let sheets: RawSheet[];
  try {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(data, { type: "array", cellDates: true });
    sheets = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name];
      const rows = ws
        ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) as unknown[][])
        : [];
      return { name, rows };
    });
  } catch {
    throw new ImportError("unreadable");
  }
  const dataset = buildDataset(sheets, fileName);
  if (!hasUsableData(dataset)) throw new ImportError("empty");
  return dataset;
}
