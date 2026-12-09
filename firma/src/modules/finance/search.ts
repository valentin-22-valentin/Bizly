import { QUICK_IDS, type QuickId } from "./answers";

/** "/" search: `q` fills in the question box, `quick` answers one of the ready-made questions at once. */
export function questionSearch(search: Record<string, unknown>): { q?: string; quick?: QuickId } {
  const q = search["q"];
  const quick = QUICK_IDS.find((id) => id === search["quick"]);
  return {
    ...(typeof q === "string" && q ? { q: q.slice(0, 500) } : {}),
    ...(quick ? { quick } : {}),
  };
}
