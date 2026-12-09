import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";
import { api } from "./api";
import { langStore, useLang, type Pair } from "./i18n";
import { logOut, session } from "./session";

const NAV: { to: string; label: Pair }[] = [
  { to: "/", label: ["Acasă", "Home"] },
  { to: "/cifre", label: ["Cifre", "Numbers"] },
  { to: "/rapoarte", label: ["Rapoarte", "Reports"] },
  { to: "/date", label: ["Date", "Data"] },
];

/** The same bar as on the pages for finding customers (web/index.html); its looks are in web/bar.css. */
export function Bar() {
  const lang = useLang();
  const say = (ro: string, en: string) => (lang === "ro" ? ro : en);
  const { user, brand } = session();
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = brand.name;
  }, [lang, brand]);
  return (
    <header className="bar no-print">
      <Link className="logo" to="/">
        <img src="/brand/logo" alt={brand.name} />
      </Link>
      <div className="mode" role="group" aria-label={say("Partea programului", "Part of the program")}>
        <a href="/#/" data-mode="b2b">
          <b>B2B</b>
          <span>{say("firme", "companies")}</span>
        </a>
        <a href="/#/people" data-mode="b2c">
          <b>B2C</b>
          <span>{say("persoane", "people")}</span>
        </a>
        <Link to="/" data-mode="firma" aria-current="page" activeProps={{}}>
          <b>{say("Firma mea", "My business")}</b>
          <span>{say("cifre, rapoarte", "figures, reports")}</span>
        </Link>
      </div>
      <nav aria-label={say("Meniu", "Menu")}>
        {NAV.map((n) => (
          <Link key={n.to} to={n.to} activeOptions={{ exact: n.to === "/" }}>
            {say(...n.label)}
          </Link>
        ))}
      </nav>
      <p className="who">
        <b>{user?.name}</b>
        <button type="button" onClick={() => void logOut().catch(() => toast.error(say("Nu a mers. Încearcă din nou.", "That didn't work. Try again.")))}>
          {say("Deconectare", "Log out")}
        </button>
      </p>
      <button
        className="lang"
        type="button"
        aria-label={say("Switch to English", "Treci la română")}
        onClick={() => {
          const next = lang === "ro" ? "en" : "ro";
          langStore.set(next);
          void api("/api/me", "PATCH", { lang: next }).catch(() => {});
        }}
      >
        <span className={lang === "en" ? "on" : ""}>EN</span>
        <span className={lang === "ro" ? "on" : ""}>RO</span>
      </button>
    </header>
  );
}
