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
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductView, StoreView, useFooterHref } from "./views";

const ORIGIN = "https://catalogo.example";
const SLUG = "loja-da-ana";
const CURSOR = "0199a0a0-0000-7000-8000-000000000009";
const FIRST_ID = "0199a0a0-0000-7000-8000-000000000001";
const SECOND_ID = "0199a0a0-0000-7000-8000-000000000002";
const MORE_LABEL = "Ver mais produtos";
const GALLERY = /<section\b([^>]*)>(.*?)<\/section>/;
const MORE_NAV = /<nav class="more">(.*?)<\/nav>/;
const MORE_MENTIONS = /Ver mais produtos/g;
const LINKS = /<a\b[^>]*>(.*?)<\/a>/g;
const IMG_TAGS = /<img\b[^>]*>/g;

const profile: PublicCatalogProfile = {
  description: "Roupas e acessórios.",
  instagram: "loja.ana",
  name: "Loja da Ana",
  slug: SLUG,
  whatsapp: "5511912345678",
};

const products: PublicCatalogPage["products"] = [
  {
    coverAssetId: "a1",
    description: null,
    id: FIRST_ID,
    name: "Camiseta básica",
    priceFrom: "49.90",
  },
  {
    coverAssetId: null,
    description: null,
    id: SECOND_ID,
    name: "Boné",
    priceFrom: null,
  },
];

const product: PublicCatalogProduct = {
  description: "Algodão penteado.",
  id: FIRST_ID,
  media: [
    { assetId: "a1", height: 480, width: 640 },
    { assetId: "a2", height: 600, width: 450 },
    { assetId: "a3", height: 320, width: 800 },
  ],
  name: "Camiseta básica",
  variants: [{ id: "v1", label: "Branca · P", price: "49.90" }],
};

/** The element inside a router with the real paths and a root loader like the app's, so Link and the footer hook work. */
async function render(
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
    history: createMemoryHistory({ initialEntries: [`/${SLUG}`] }),
    routeTree: root.addChildren([store, detail]),
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

const storePage = (next: string | null) =>
  render(
    (href) => (
      <StoreView
        footerHref={href}
        page={{ next, products }}
        profile={profile}
        slug={SLUG}
      />
    ),
    null
  );

const productPage = (item: PublicCatalogProduct) =>
  render(
    (href) => (
      <ProductView
        footerHref={href}
        origin={ORIGIN}
        product={item}
        profile={profile}
        slug={SLUG}
      />
    ),
    null
  );

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

describe("Ver mais produtos", () => {
  it("is one link in nav.more, with the whole cursor in the href", async () => {
    const html = await storePage(CURSOR);
    expect(html.match(MORE_MENTIONS)).toHaveLength(1);
    const nav = MORE_NAV.exec(html);
    expect(nav).not.toBeNull();
    const links = [...(nav?.[1] ?? "").matchAll(LINKS)];
    expect(links).toHaveLength(1);
    const [tag, text] = links[0] ?? [];
    expect(text).toBe(MORE_LABEL);
    expect(
      new URL(attr(tag ?? "", "href") ?? "", ORIGIN).searchParams.get("after")
    ).toBe(CURSOR);
    expect(attr(tag ?? "", "class")).toBe("btn");
    expect(html).toContain("Camiseta básica");
    expect(html).toContain("Boné");
  });

  it("is not written when there is no next page", async () => {
    const html = await storePage(null);
    expect(html).not.toContain(MORE_LABEL);
    expect(html).not.toContain('class="more"');
    expect(html).toContain("Camiseta básica");
    expect(html).toContain("Boné");
  });
});

describe("the photo strip of the product", () => {
  it("is a focusable, named section and each photo declares its own size", async () => {
    const html = await productPage(product);
    const found = GALLERY.exec(html);
    expect(found).not.toBeNull();
    const gallery = found?.[1] ?? "";
    expect(attr(gallery, "aria-label")).toBe("Fotos do produto");
    expect(attr(gallery, "class")).toBe("gallery");
    expect(attr(gallery, "tabindex")).toBe("0");

    const images = (found?.[2] ?? "").match(IMG_TAGS) ?? [];
    expect(images).toHaveLength(product.media.length);
    for (const [index, image] of images.entries()) {
      const media = product.media[index];
      expect(attr(image, "width")).toBe(String(media?.width));
      expect(attr(image, "height")).toBe(String(media?.height));
      expect(attr(image, "loading")).toBe(index === 0 ? "eager" : "lazy");
    }
  });
});
