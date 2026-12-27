// @vitest-environment happy-dom
import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { ProductView, StoreView, useListCursor } from "./views";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CURSOR = "0199a0a0-0000-7000-8000-000000000900";
const NEXT_CURSOR = "0199a0a0-0000-7000-8000-000000000901";
const PRODUCT_ID = "0199a0a0-0000-7000-8000-000000000001";
const PRODUCT_PATH = `/loja-da-ana/p/${PRODUCT_ID}`;

const profile: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: "Loja da Ana",
  slug: "loja-da-ana",
  whatsapp: null,
};
const product: PublicCatalogProduct = {
  description: null,
  id: PRODUCT_ID,
  media: [],
  name: "Camiseta básica",
  variants: [{ id: "v1", label: null, price: "49.90" }],
};
const page: PublicCatalogPage = {
  next: NEXT_CURSOR,
  products: [
    {
      coverAssetId: null,
      description: null,
      id: PRODUCT_ID,
      name: "Camiseta básica",
      priceFrom: "49.90",
    },
  ],
};

const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
});

/**
 * The two real paths in a router running in the browser, started at `entry`. `hold` keeps every load after it
 * waiting, so the page the visitor is leaving stays on screen with the address already the new one.
 * With `isServer` the links render as in the HTML the Worker sends.
 */
async function open(entry: string, { isServer = false } = {}) {
  let gate = Promise.resolve();
  const root = createRootRoute();
  const store = createRoute({
    component: Store,
    gcTime: 0,
    getParentRoute: () => root,
    loader: () => gate,
    loaderDeps: ({ search }) => ({ after: search.after }),
    path: "/$slug",
    staleTime: 0,
    validateSearch: (search: Record<string, unknown>): { after?: string } =>
      typeof search.after === "string" ? { after: search.after } : {},
  });
  const detail = createRoute({
    component: Detail,
    getParentRoute: () => root,
    loader: () => gate,
    path: "/$slug/p/$productId",
  });
  function Store() {
    const { after } = store.useSearch();
    return (
      <StoreView
        {...(after === undefined ? {} : { after })}
        footerHref={null}
        page={page}
        profile={profile}
        slug="loja-da-ana"
      />
    );
  }
  function Detail() {
    const after = useListCursor();
    return (
      <ProductView
        {...(after === undefined ? {} : { after })}
        footerHref={null}
        origin="https://catalogo.example"
        product={product}
        profile={profile}
        slug="loja-da-ana"
      />
    );
  }
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [entry] }),
    isServer,
    routeTree: root.addChildren([store, detail]),
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const reactRoot = createRoot(container);
  unmounts.push(() => {
    act(() => reactRoot.unmount());
    container.remove();
  });
  await act(async () => {
    await router.load();
    const app = <RouterProvider router={router as never} />;
    if (isServer) {
      container.innerHTML = renderToStaticMarkup(app);
    } else {
      reactRoot.render(app);
    }
  });

  const link = (text: string) => {
    const found = [...container.querySelectorAll("a")].find((anchor) =>
      anchor.textContent?.includes(text)
    );
    if (!found) {
      throw new Error(`no link with "${text}"`);
    }
    return found;
  };

  return {
    async click(text: string) {
      await act(async () => {
        link(text).dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true })
        );
        // lets act flush what the click started
        await Promise.resolve();
      });
    },
    hold() {
      let release: () => void = () => undefined;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => act(async () => release());
    },
    link,
    router,
    title: () => container.querySelector("h1")?.textContent,
  };
}

describe("the store button of the product page is never the current page", () => {
  it("when the product is opened directly", async () => {
    const app = await open(PRODUCT_PATH);

    const button = app.link("Loja da Ana");
    expect(button.getAttribute("href")).toBe("/loja-da-ana");
    expect(button.getAttribute("aria-current")).toBeNull();
    expect(button.classList.contains("btn-sm")).toBe(true);
  });

  it("in the page the server sends", async () => {
    const app = await open(PRODUCT_PATH, { isServer: true });

    const button = app.link("Loja da Ana");
    expect(button.getAttribute("href")).toBe("/loja-da-ana");
    expect(button.getAttribute("aria-current")).toBeNull();
  });

  it("when it was opened from the second page of the list, also while that page loads", async () => {
    const app = await open(`/loja-da-ana?after=${CURSOR}`);
    await app.click("Camiseta básica");
    expect(app.title()).toBe("Camiseta básica");
    const href = `/loja-da-ana?after=${CURSOR}`;
    expect(app.link("Loja da Ana").getAttribute("href")).toBe(href);
    expect(app.link("Loja da Ana").getAttribute("aria-current")).toBeNull();

    const release = app.hold();
    await app.click("Loja da Ana");

    expect(app.router.state.location.href).toBe(href);
    expect(app.title()).toBe("Camiseta básica");
    expect(app.link("Loja da Ana").getAttribute("href")).toBe(href);
    expect(app.link("Loja da Ana").getAttribute("aria-current")).toBeNull();
    await release();
    expect(app.title()).toBe("Loja da Ana");
  });
});

describe("the links of the list never announce the current page", () => {
  it("back to the start, shown on the second page, leads to another page", async () => {
    const app = await open(`/loja-da-ana?after=${CURSOR}`);

    const back = app.link("Voltar ao início");
    expect(back.getAttribute("href")).toBe("/loja-da-ana");
    expect(back.getAttribute("aria-current")).toBeNull();
  });

  it.each([
    ["Próxima página", "/loja-da-ana"],
    ["Voltar ao início", `/loja-da-ana?after=${CURSOR}`],
  ])(
    "%s, while its page loads with the list still on screen",
    async (text, entry) => {
      const app = await open(entry);
      expect(app.link(text).getAttribute("aria-current")).toBeNull();

      const release = app.hold();
      await app.click(text);

      expect(app.title()).toBe("Loja da Ana");
      expect(app.link(text).getAttribute("aria-current")).toBeNull();
      await release();
    }
  );
});
