import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import { describe, expect, it } from "vitest";
import { render } from "./render-test-support";
import { ProductView, StoreView } from "./views";

const CURSOR = "0199a0a0-0000-7000-8000-000000000900";
const PRODUCT_ID = "0199a0a0-0000-7000-8000-000000000001";
const ORIGIN = "https://catalogo.example";
// the router adds its own class to a link to the address it is on
const STORE_BUTTON = /<a\b[^>]*class="btn btn-sm(?: [^"]*)?"[^>]*>/;
const CARD = /<a\b[^>]*class="card"[^>]*>/;
const HREF = /\shref="([^"]*)"/;
const WA_HREF = /href="(https:\/\/wa\.me[^"]+)"/;

const profile: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: "Loja da Ana",
  slug: "loja-da-ana",
  whatsapp: "5511912345678",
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

const productPage = (after?: string) =>
  render(
    (href) => (
      <ProductView
        {...(after === undefined ? {} : { after })}
        footerHref={href}
        origin={ORIGIN}
        product={product}
        profile={profile}
        slug="loja-da-ana"
      />
    ),
    null
  );

const hrefOf = (html: string, tag: RegExp) =>
  HREF.exec(tag.exec(html)?.[0] ?? "")?.[1];

describe("the store button of the product page", () => {
  it("goes to the page of the list it was given", async () => {
    expect(hrefOf(await productPage(CURSOR), STORE_BUTTON)).toBe(
      `/loja-da-ana?after=${CURSOR}`
    );
  });

  it("goes to the first page without one", async () => {
    expect(hrefOf(await productPage(), STORE_BUTTON)).toBe("/loja-da-ana");
  });

  it("leaves the question to the store as it is", async () => {
    const asked = WA_HREF.exec(await productPage(CURSOR))?.[1];
    expect(asked).toBeDefined();
    expect(asked).toBe(WA_HREF.exec(await productPage())?.[1]);
  });
});

describe("a card of the second page of the list", () => {
  it("links to the same address of the product as on the first", async () => {
    const html = await render(
      (href) => (
        <StoreView
          after={CURSOR}
          footerHref={href}
          page={page}
          profile={profile}
          slug="loja-da-ana"
        />
      ),
      null
    );
    expect(hrefOf(html, CARD)).toBe(`/loja-da-ana/p/${PRODUCT_ID}`);
  });
});
