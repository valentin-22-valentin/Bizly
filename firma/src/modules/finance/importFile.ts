import { readWorkbook } from "./parse/readFile";
import { saveCompany } from "./store";

/** Reads a workbook in the browser and makes it the user's data (the old conversation is cleared). */
export async function importFile(getData: () => Promise<ArrayBuffer>, name: string): Promise<void> {
  await saveCompany(await readWorkbook(await getData(), name));
}
