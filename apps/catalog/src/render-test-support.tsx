import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useFooterHref } from "./views";

/** The element inside a router with the real paths and a root loader like the app's, so Link and the footer hook work. */
export async function render(
  view: (footerHref: string | null) => ReactNode,
  footerHref: string | null
): Promise<string> {
  const root = createRootRoute({
    component: () => {
      const href = useFooterHref();
      return (
        <>
          {view(href)}
          <Outlet />
        </>
      );
    },
    loader: () => ({ footerHref }),
  });
  const store = createRoute({
    component: () => null,
    getParentRoute: () => root,
    path: "/$slug",
  });
  const detail = createRoute({
    component: () => null,
    getParentRoute: () => root,
    path: "/$slug/p/$productId",
  });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/loja-da-ana"] }),
    routeTree: root.addChildren([store, detail]),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}
