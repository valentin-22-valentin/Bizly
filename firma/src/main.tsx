import { createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { Toaster } from "@/components/ui/sonner";
import { AssistantLauncher } from "@/modules/finance/components/Assistant";
import { DataPage } from "@/modules/finance/components/DataPage";
import { HomePage } from "@/modules/finance/components/HomePage";
import { NumbersPage } from "@/modules/finance/components/NumbersPage";
import { ReportsPage } from "@/modules/finance/components/ReportsPage";
import { detailSearch } from "@/modules/finance/details";
import { questionSearch } from "@/modules/finance/search";
import { loadCompany } from "@/modules/finance/store";
import { Bar } from "@/shared/Bar";
import { langStore } from "@/shared/i18n";
import { loadSession, WHO } from "@/shared/session";
import "./styles.css";

const root = createRootRoute({
  component: () => (
    <>
      <Bar />
      <Outlet />
      <AssistantLauncher />
      <Toaster position="bottom-center" offset={24} mobileOffset={{ bottom: "calc(var(--tabs, 0px) + 12px)" }} />
    </>
  ),
});
const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: "/", validateSearch: questionSearch, component: HomePage }),
  createRoute({ getParentRoute: () => root, path: "/cifre", validateSearch: detailSearch, component: NumbersPage }),
  createRoute({ getParentRoute: () => root, path: "/rapoarte", component: ReportsPage }),
  createRoute({ getParentRoute: () => root, path: "/date", component: DataPage }),
]);
const router = createRouter({ routeTree, basepath: "/firma", scrollRestoration: true });
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// Somebody logged in or out in another tab.
window.addEventListener("storage", (e) => e.key === WHO && location.reload());

const { user } = await loadSession();
if (!user) location.replace("/");
else {
  langStore.set(user.lang);
  await loadCompany(user.name);
  createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
}
