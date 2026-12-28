import type {
  PublicCatalogPage,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import { describe, expect, it } from "vitest";
import { render } from "./render-test-support";
import { StoreView } from "./views";

const CARD_PRICE = /<span class="card-price">(.*?)<\/span><\/a>/;

const withContact: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: "Loja da Ana",
  slug: "loja-da-ana",
  whatsapp: "5511912345678",
};
const withoutContact: PublicCatalogProfile = {
  ...withContact,
  whatsapp: null,
};

async function cardPrice(
  profile: PublicCatalogProfile,
  priceFrom: string | null
): Promise<string | undefined> {
  const page: PublicCatalogPage = {
    next: null,
    products: [
      {
        coverAssetId: null,
        description: null,
        id: "0199a0a0-0000-7000-8000-000000000001",
        name: "Camiseta básica",
        priceFrom,
      },
    ],
  };
  const html = await render(
    (href) => (
      <StoreView
        footerHref={href}
        page={page}
        profile={profile}
        slug="loja-da-ana"
      />
    ),
    null
  );
  return CARD_PRICE.exec(html)?.[1];
}

describe("the price line of a card in the list", () => {
  it.each([
    ["Preço sob consulta", withContact],
    ["Preço não informado", withoutContact],
  ])("marks '%s' as the product page does", async (label, profile) => {
    expect(await cardPrice(profile, null)).toBe(
      `<span class="unknown">${label}</span>`
    );
  });

  it("leaves a price without the mark", async () => {
    const line = await cardPrice(withContact, "49.90");
    expect(line).toContain("a partir de");
    expect(line).not.toContain("unknown");
  });
});
