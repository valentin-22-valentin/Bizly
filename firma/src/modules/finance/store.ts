import { useMemo } from "react";
import { api } from "@/shared/api";
import { createStore } from "@/shared/persist";
import { computeMetrics, type Metrics } from "./metrics";
import type { ChartId } from "./facts";
import { balanceKind } from "./parse/workbook";
import type { Dataset } from "./types";

/** What is in the database about the user's business; nothing of it is kept in the browser. */
export const datasetStore = createStore<Dataset | null>("", null, { read: () => undefined, write: () => {}, clear: () => {} });

export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Set on answers that failed, so the UI can show a plain explanation. */
  error?: string;
  /** The assistant would not answer this. */
  refused?: boolean;
  /** Ids of the facts (see facts.ts) this answer relies on; shown as its source. */
  facts?: string[];
  chart?: ChartId;
}

let chatKey = "bizly.chat";
/** Until the tab is closed. */
export const chatStore = createStore<ChatEntry[]>("", [], {
  read: () => {
    const raw = sessionStorage.getItem(chatKey);
    return raw ? (JSON.parse(raw) as ChatEntry[]) : undefined;
  },
  write: (chat) => sessionStorage.setItem(chatKey, JSON.stringify(chat)),
  clear: () => sessionStorage.removeItem(chatKey),
});
export function clearChat() {
  chatStore.set([]);
  return api("/api/assistant", "DELETE");
}

function show({ dataset }: { dataset: Dataset | null }) {
  datasetStore.set(dataset && { ...dataset, balance: dataset.balance.map((b) => ({ ...b, kind: balanceKind(b.label) })) });
}
export async function loadCompany(user: string) {
  chatKey = `bizly.chat.${user}`;
  show(await api("/api/firma"));
}
export async function saveCompany(dataset: Dataset) {
  show(await api("/api/firma", "PUT", dataset));
  chatStore.set([]);
}
export async function removeCompany() {
  show(await api("/api/firma", "DELETE"));
  chatStore.set([]);
}

export function useFinance(): { dataset: Dataset | null; metrics: Metrics | null } {
  const dataset = datasetStore.use();
  const metrics = useMemo(() => (dataset ? computeMetrics(dataset) : null), [dataset]);
  return { dataset, metrics };
}
