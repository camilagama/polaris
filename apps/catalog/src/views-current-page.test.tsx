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
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductView, StoreView } from "./views";

const CURSOR = "0199a0a0-0000-7000-8000-000000000900";
const PRODUCT_ID = "0199a0a0-0000-7000-8000-000000000001";
const PRODUCT_PATH = `/loja-da-ana/p/${PRODUCT_ID}`;
const LINK = /<a\b([^>]*)>(.*?)<\/a>/g;
// how Link reads the address: as the Worker does for the HTML it sends, or as the browser does
const SIDES = [
  ["in the page the server sends", true],
  ["in the browser", false],
] as const;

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
  next: null,
  products: [],
};

const productView = (after?: string) => (
  <ProductView
    {...(after === undefined ? {} : { after })}
    footerHref={null}
    origin="https://catalogo.example"
    product={product}
    profile={profile}
    slug="loja-da-ana"
  />
);

/**
 * The link with that text in `view`, put on screen by a router that is at `entry`. The address matters: it is
 * what Link compares its destination with.
 */
async function linkAt(
  entry: string,
  view: ReactNode,
  text: string,
  isServer: boolean
) {
  const root = createRootRoute({ component: () => view });
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [entry] }),
    isServer,
    // without it the browser side reads the origin from `window`, absent here
    origin: "http://localhost",
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/$slug" }),
      createRoute({
        getParentRoute: () => root,
        path: "/$slug/p/$productId",
      }),
    ]),
  });
  await router.load();
  const html = renderToStaticMarkup(
    <RouterProvider router={router as never} />
  );
  const tag = [...html.matchAll(LINK)].find((found) =>
    found[2]?.includes(text)
  )?.[1];
  if (tag === undefined) {
    throw new Error(`no link with "${text}"`);
  }
  const attribute = (name: string) =>
    new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return {
    className: attribute("class"),
    current: attribute("aria-current"),
    href: attribute("href"),
  };
}

describe.each(SIDES)(
  "no link announces the current page, %s",
  (_, isServer) => {
    it("the store button of a product opened directly", async () => {
      const button = await linkAt(
        PRODUCT_PATH,
        productView(),
        "Loja da Ana",
        isServer
      );

      expect(button.href).toBe("/loja-da-ana");
      expect(button.current).toBeUndefined();
      expect(button.className).toContain("btn btn-sm");
    });

    it("the store button with the second page of the list kept", async () => {
      const button = await linkAt(
        PRODUCT_PATH,
        productView(CURSOR),
        "Loja da Ana",
        isServer
      );

      expect(button.href).toBe(`/loja-da-ana?after=${CURSOR}`);
      expect(button.current).toBeUndefined();
    });

    it("back to the start, on the second page of the list", async () => {
      const back = await linkAt(
        `/loja-da-ana?after=${CURSOR}`,
        <StoreView
          after={CURSOR}
          footerHref={null}
          page={page}
          profile={profile}
          slug="loja-da-ana"
        />,
        "Voltar ao início",
        isServer
      );

      expect(back.href).toBe("/loja-da-ana");
      expect(back.current).toBeUndefined();
    });
  }
);
