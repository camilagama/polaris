import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import { describe, expect, it } from "vitest";
import { hasContact, whatsappLink } from "./format";
import { render } from "./render-test-support";
import { ProductView, StoreView } from "./views";

const WA_HREF = /href="(https:\/\/wa\.me[^"]+)"/;
const PRODUCT_ID = "0199a0a0-0000-7000-8000-000000000001";

describe("a Brazilian mobile number stored without the country code", () => {
  it.each([
    ["11912345678", "5511912345678"],
    ["55912345678", "5555912345678"],
    ["99987654321", "5599987654321"],
  ])("%s goes to wa.me as %s", (stored, dialled) => {
    expect(whatsappLink(stored)).toBe(`https://wa.me/${dialled}`);
    expect(whatsappLink(stored, "Olá!")).toBe(
      `https://wa.me/${dialled}?text=Ol%C3%A1!`
    );
  });

  it.each([
    ["with the country code", "5511912345678"],
    ["ten digits", "1234567890"],
    ["a ten-digit landline", "1134567890"],
    ["fifteen digits", "123456789012345"],
    ["ten digits with a 9 after the area code", "1191234567"],
    ["twelve digits starting like a mobile", "119123456789"],
    ["eleven digits without the 9 after the area code", "11812345678"],
    ["eleven digits with a zero first in the area code", "01912345678"],
    ["eleven digits with a zero second in the area code", "10912345678"],
  ])("leaves %s as stored", (_case, stored) => {
    expect(whatsappLink(stored)).toBe(`https://wa.me/${stored}`);
  });

  it.each(["119123456", "1191234567890123"])(
    "still makes no link out of %s",
    (stored) => {
      expect(whatsappLink(stored)).toBeNull();
    }
  );

  it("still counts as a way to contact the store", () => {
    expect(hasContact({ instagram: null, whatsapp: "11912345678" })).toBe(true);
  });
});

const profile: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: "Loja da Ana",
  slug: "loja-da-ana",
  whatsapp: "11912345678",
};
const product: PublicCatalogProduct = {
  description: null,
  id: PRODUCT_ID,
  media: [],
  name: "Camiseta básica",
  variants: [{ id: "v1", label: null, price: "49.90" }],
};
const page: PublicCatalogPage = { next: null, products: [] };

const waPath = (html: string) => {
  const url = new URL(WA_HREF.exec(html)?.[1] ?? "");
  return url.origin + url.pathname;
};

describe("both WhatsApp buttons of the catalog", () => {
  it("the one of the store completes the country code", async () => {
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
    expect(waPath(html)).toBe("https://wa.me/5511912345678");
  });

  it("the one of the product completes the country code", async () => {
    const html = await render(
      (href) => (
        <ProductView
          footerHref={href}
          origin="https://catalogo.example"
          product={product}
          profile={profile}
          slug="loja-da-ana"
        />
      ),
      null
    );
    expect(waPath(html)).toBe("https://wa.me/5511912345678");
  });
});
