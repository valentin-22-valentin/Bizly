import { api } from "./api";
import type { Lang } from "./i18n";

export interface Me {
  user: { name: string; lang: Lang } | null;
  brand: { name: string; parts: string[] };
}

let me: Me = { user: null, brand: { name: "Bizly", parts: [] } };
export const session = () => me;
export async function loadSession(): Promise<Me> {
  me = await api<Me>("/api/me");
  return me;
}

/** The same keys as in web/js: the two halves of the program share the language and know when somebody logs out. */
export const WHO = "search.who";
export async function logOut() {
  await api("/api/logout", "POST", {});
  sessionStorage.clear();
  localStorage.setItem(WHO, "");
  location.replace("/");
}
