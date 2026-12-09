import { useSyncExternalStore } from "react";
import type { QuickId } from "./answers";

/** What the assistant should start with when it opens: a typed question to fill in, or a ready-made one to answer. */
export interface Ask {
  q?: string;
  quick?: QuickId;
}

interface State {
  open: boolean;
  ask: Ask | null;
}

const closed: State = { open: false, ask: null };
let state = closed;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

/** The floating assistant: any screen opens it, optionally on a subject, without leaving the page. */
export const assistant = {
  open: (ask?: Ask) => set({ open: true, ask: ask && (ask.q || ask.quick) ? ask : state.ask }),
  close: () => set({ ...state, open: false }),
  toggle: () => set({ ...state, open: !state.open }),
  /** Phones show the assistant full-screen, so following a link out of it has to close it. */
  closeOnPhone: () => {
    if (window.matchMedia("(max-width: 639px)").matches) set({ ...state, open: false });
  },
  clearAsk: () => {
    if (state.ask) set({ ...state, ask: null });
  },
  use: () =>
    useSyncExternalStore(
      (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      () => state,
      () => closed,
    ),
};
