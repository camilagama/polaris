import { describe, expect, it } from "vitest";
import type { PageHead } from "./seo";
import { keepOutOfSearch, productHead, storeHead, summarize } from "./seo";

const profile = {
  description: "Roupas feitas à mão",
  instagram: null,
  name: "Loja da Ana",
  slug: "loja-da-ana",
  whatsapp: null,
};
const product = {
  description: null,
  id: "0199a0a0-0000-7000-8000-000000000001",
  media: [],
  name: "Vestido",
  variants: [{ id: "a", label: null, price: "149.90" }],
};
const origin = "https://catalogo.example";

const metaValue = (head: PageHead, key: string) =>
  head.meta.find((entry) => entry.name === key || entry.property === key)
    ?.content;

const describedWithPrices = (...prices: string[]) =>
  metaValue(
    productHead({
      origin,
      product: {
        ...product,
        variants: prices.map((price) => ({ id: price, label: price, price })),
      },
      profile,
    }),
    "description"
  );

describe("the tags a social preview reads", () => {
  it("repeats the title and the description, and names the site and the language", () => {
    const head = storeHead({ origin, profile });
    expect(metaValue(head, "og:description")).toBe("Roupas feitas à mão");
    expect(metaValue(head, "twitter:title")).toBe("Loja da Ana");
    expect(metaValue(head, "twitter:description")).toBe("Roupas feitas à mão");
    expect(metaValue(head, "og:site_name")).toBe("Polaris");
    expect(metaValue(head, "og:locale")).toBe("pt_BR");
  });

  it("shows the first picture of a product, not a later one", () => {
    const head = productHead({
      origin,
      product: {
        ...product,
        media: [
          { assetId: "first", height: 400, width: 300 },
          { assetId: "second", height: 400, width: 300 },
        ],
      },
      profile,
    });
    expect(metaValue(head, "og:image")).toBe(
      `${origin}/loja-da-ana/m/${product.id}/first?s=640`
    );
  });
});

describe("the price a product description announces", () => {
  it("states the price of a product with a single priced variant", () => {
    expect(describedWithPrices("149.90")).toBe(
      "Vestido a partir de R$ 149,90 em Loja da Ana."
    );
  });

  it("compares the reais as reais: 1,99 is cheaper than 2,00", () => {
    expect(describedWithPrices("2.00", "1.99", "3.00")).toContain("R$ 1,99");
  });

  it("reads a single decimal as tens of cents: 10,10 is cheaper than 10,5", () => {
    expect(describedWithPrices("10.5", "10.10", "11.00")).toContain("R$ 10,10");
  });
});

describe("where a long description is cut", () => {
  it("keeps 160 characters whole and cuts the 161st", () => {
    expect(summarize("a".repeat(160))).toBe("a".repeat(160));
    expect(summarize("a".repeat(161))).toBe(`${"a".repeat(159)}…`);
  });

  it("goes back to the last whole word", () => {
    expect(summarize("tecido ".repeat(40))).toBe(
      `${"tecido ".repeat(22).trimEnd()}…`
    );
  });

  it("cuts inside a word rather than lose most of the text", () => {
    expect(summarize(`Oi ${"x".repeat(300)}`)).toBe(`Oi ${"x".repeat(156)}…`);
  });

  it("counts an emoji as one character and never splits it", () => {
    expect(summarize("🎉".repeat(160))).toBe("🎉".repeat(160));
    expect(summarize("🎉".repeat(200))).toBe(`${"🎉".repeat(159)}…`);
  });
});

describe("the tag of a page that is kept out of search", () => {
  it("is a robots noindex", () => {
    expect(keepOutOfSearch).toEqual({ content: "noindex", name: "robots" });
  });
});
