import { useSyncExternalStore } from "react";

/**
 * Tiny browser-only persistent store. The server (and the first client render)
 * always sees `initial`, so there is never a hydration mismatch.
 */
export interface Store<T> {
  get(): T;
  set(next: T | ((prev: T) => T)): void;
  reset(): void;
  use(): T;
}

interface Options<T> {
  /** Custom reader; return undefined when nothing is saved. */
  read?: () => T | undefined;
  /** Custom writer. */
  write?: (value: T) => void;
  /** Custom remover, used by reset(). */
  clear?: () => void;
}

export function createStore<T>(key: string, initial: T, options: Options<T> = {}): Store<T> {
  let state = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  const read =
    options.read ??
    (() => {
      const raw = window.localStorage.getItem(key);
      return raw == null ? undefined : (JSON.parse(raw) as T);
    });
  const write = options.write ?? ((value: T) => window.localStorage.setItem(key, JSON.stringify(value)));
  const clear = options.clear ?? (() => window.localStorage.removeItem(key));

  function ensureLoaded() {
    if (loaded || typeof window === "undefined") return;
    loaded = true;
    try {
      const saved = read();
      if (saved !== undefined) {
        state =
          typeof initial === "object" && initial !== null && !Array.isArray(initial)
            ? { ...initial, ...saved }
            : saved;
      }
    } catch {
      // Corrupt or unavailable storage: keep defaults.
    }
  }

  function emit() {
    listeners.forEach((l) => l());
  }

  return {
    get() {
      ensureLoaded();
      return state;
    },
    set(next) {
      ensureLoaded();
      state = typeof next === "function" ? (next as (prev: T) => T)(state) : next;
      try {
        write(state);
      } catch {
        // Storage full or blocked: the value still lives in memory for this visit.
      }
      emit();
    },
    reset() {
      loaded = true;
      state = initial;
      try {
        clear();
      } catch {
        // ignore
      }
      emit();
    },
    use() {
      return useSyncExternalStore(
        (l) => {
          listeners.add(l);
          return () => listeners.delete(l);
        },
        () => {
          ensureLoaded();
          return state;
        },
        () => initial,
      );
    },
  };
}

/** True once the page is running in the browser (false on the server and on first paint). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
