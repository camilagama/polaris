import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import { describe, expect, it } from "vitest";
import { render } from "./render-test-support";
import {
  ProductView,
  StoreView,
  UnavailableView,
  NotFoundView,
  HomeView,
} from "./views";

const ORIGIN = "https://catalogo.example";
const SLUG = "loja-da-ana";
const CURSOR = "0199a0a0-0000-7000-8000-000000000009";
const FIRST_ID = "0199a0a0-0000-7000-8000-000000000001";
const SITE = "https://polaris.example/";

const profile: PublicCatalogProfile = {
  description: "Roupas e acessórios.",
  instagram: "loja.ana",
  name: "Loja da Ana",
  slug: SLUG,
  whatsapp: "5511912345678",
};
const onlyInstagram = { ...profile, whatsapp: null };
const noContact = { ...profile, instagram: null, whatsapp: null };

const photo = (assetId: string) => ({ assetId, height: 640, width: 640 });
const product: PublicCatalogProduct = {
  description: "Algodão penteado.",
  id: FIRST_ID,
  media: [photo("a1"), photo("a2"), photo("a3"), photo("a4")],
  name: "Camiseta básica",
  variants: [{ id: "v1", label: null, price: "49.90" }],
};
const page: PublicCatalogPage = {
  next: null,
  products: [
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
      id: "0199a0a0-0000-7000-8000-000000000002",
      name: "Boné",
      priceFrom: null,
    },
  ],
};

const store = (
  options: {
    after?: string;
    next?: string | null;
    p?: PublicCatalogProfile;
  } = {}
) =>
  render(
    (href) => (
      <StoreView
        {...(options.after === undefined ? {} : { after: options.after })}
        footerHref={href}
        page={{ ...page, next: options.next ?? null }}
        profile={options.p ?? profile}
        slug={SLUG}
      />
    ),
    null
  );

const detail = (item: PublicCatalogProduct, p = profile) =>
  render(
    (href) => (
      <ProductView
        footerHref={href}
        origin={ORIGIN}
        product={item}
        profile={p}
        slug={SLUG}
      />
    ),
    null
  );

const LINKS = /<a\b[^>]*>[\s\S]*?<\/a>/g;
const MORE_NAV = /<nav class="more">([\s\S]*?)<\/nav>/;
const STRIP = /<section\b[^>]*>([\s\S]*?)<\/section>/;
const HREF = /\shref="([^"]*)"/;
const PRIMARY_BUTTON = /btn-primary/g;
const BLANKS = /\s+/g;
const links = (html: string) => html.match(LINKS) ?? [];

const stripTags = (html: string) => {
  let out = "";
  let inTag = false;
  for (const char of html) {
    if (char === "<") {
      inTag = true;
    } else if (char === ">" && inTag) {
      inTag = false;
    } else if (!inTag) {
      out += char;
    }
  }
  return out;
};
const text = (html: string) => stripTags(html).replace(BLANKS, " ").trim();

const hostOf = (tag: string) => {
  try {
    return new URL(HREF.exec(tag)?.[1] ?? "").hostname;
  } catch {
    return "";
  }
};
const linksTo = (html: string, host: string) =>
  links(html).filter((tag) => hostOf(tag) === host);

describe("Próxima página e Voltar ao início (CFG-44)", () => {
  it("the first page has only the way forward, and no way back", async () => {
    const html = await store({ next: CURSOR });
    const nav = MORE_NAV.exec(html)?.[1] ?? "";
    expect(links(nav).map(text)).toEqual(["Próxima página"]);
    expect(html).not.toContain("Voltar ao início");
    expect(html).not.toContain("Ver mais produtos");
  });

  it("from the second page on, 'Voltar ao início' comes before 'Próxima página' and points at the store without a cursor", async () => {
    const html = await store({ after: CURSOR, next: `${CURSOR}1` });
    const nav = MORE_NAV.exec(html)?.[1] ?? "";
    const anchors = links(nav);
    expect(anchors.map(text)).toEqual(["Voltar ao início", "Próxima página"]);
    expect(anchors[0]).toContain(`href="/${SLUG}"`);
    expect(anchors[0]).not.toContain("after=");
    expect(anchors[1]).toContain("after=");
  });

  it("the last page after the first still has the way back", async () => {
    const html = await store({ after: CURSOR });
    const nav = MORE_NAV.exec(html)?.[1] ?? "";
    expect(links(nav).map(text)).toEqual(["Voltar ao início"]);
  });
});

describe("Tentar novamente na página de erro (CFG-43)", () => {
  it("is a plain link to the address being shown, with the footer still there", async () => {
    const html = await render(
      (href) => <UnavailableView footerHref={href} />,
      SITE
    );
    const retry = links(html).filter((tag) => text(tag) === "Tentar novamente");
    expect(retry).toHaveLength(1);
    expect(retry[0]).toContain(`href="/${SLUG}"`);
    expect(retry[0]).toContain('class="btn"');
    expect(html).toContain("Catálogo feito com");
    expect(html).not.toContain("Tente de novo");
  });

  it("the pages that have no way out do not get one", async () => {
    const views = await Promise.all([
      render((href) => <NotFoundView footerHref={href} />, null),
      render((href) => <HomeView footerHref={href} />, null),
    ]);
    for (const html of views) {
      expect(html).not.toContain("Tentar novamente");
    }
  });
});

describe("o rodapé é só texto (CFG-61)", () => {
  it("has no dot before 'Catálogo feito com Polaris'", async () => {
    for (const html of await Promise.all([store(), detail(product)])) {
      expect(html).toContain("Catálogo feito com Polaris");
      expect(html).not.toContain('class="dot"');
    }
  });
});

describe("the question on the product page (CFG-42, CFG-60)", () => {
  it("'Perguntar no WhatsApp' is the primary button, the only one", async () => {
    const html = await detail(product);
    const ask = linksTo(html, "wa.me");
    expect(ask).toHaveLength(1);
    expect(ask[0]).toContain('class="btn btn-primary"');
    expect(html.match(PRIMARY_BUTTON)).toHaveLength(1);
    expect(html).not.toContain("instagram.com");
  });

  it("without a valid WhatsApp the Instagram of the store is the primary button, with the hint of another tab", async () => {
    const pages = await Promise.all(
      [onlyInstagram, { ...profile, whatsapp: "12345" }].map((p) =>
        detail(product, p)
      )
    );
    for (const html of pages) {
      const ask = linksTo(html, "www.instagram.com");
      expect(ask.map(text)).toEqual(["Ver no Instagram (abre em outra aba)"]);
      expect(ask[0]).toContain('class="btn btn-primary"');
      expect(ask[0]).toContain('target="_blank"');
      expect(ask[0]).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain("Perguntar no WhatsApp");
      expect(html).not.toContain("wa.me");
    }
  });

  it("without any contact there is no button and no empty box where it would be", async () => {
    const html = await detail(product, noContact);
    expect(html).not.toContain("btn-primary");
    expect(html).not.toContain('class="ask"');
  });
});

describe("a product without variation (CFG-48)", () => {
  it("shows the price alone: no list, no 'Único'", async () => {
    const html = await detail(product);
    expect(html).not.toContain('class="variants"');
    expect(html).not.toContain("Único");
    expect(html).toContain(
      '<p class="single-price"><strong class="price"><small class="currency">R$</small>49<small class="cents">,90</small></strong></p>'
    );
  });

  it("says 'Preço sob consulta' or 'Preço não informado' when that one variant has no price", async () => {
    const item = {
      ...product,
      variants: [{ id: "v1", label: null, price: null }],
    };
    expect(await detail(item)).toContain(
      '<p class="single-price"><span class="unknown">Preço sob consulta</span></p>'
    );
    expect(await detail(item, noContact)).toContain(
      '<span class="unknown">Preço não informado</span>'
    );
  });

  it("keeps the list for a labelled variant and for two or more variants", async () => {
    const labelled = {
      ...product,
      variants: [{ id: "v1", label: "P", price: "49.90" }],
    };
    const two = {
      ...product,
      variants: [
        { id: "v1", label: null, price: "49.90" },
        { id: "v2", label: "G", price: "59.90" },
      ],
    };
    for (const html of await Promise.all([detail(labelled), detail(two)])) {
      expect(html).toContain('<ul class="variants">');
      expect(html).not.toContain("single-price");
    }
    expect(await detail(two)).toContain("Único");
  });
});

describe("the photos of the product page (CFG-46, CFG-60)", () => {
  it("count the photos under the strip: '1 de 4', for the eyes only", async () => {
    const html = await detail(product);
    expect(html).toContain(
      '<p aria-hidden="true" class="gallery-count">1 de 4</p>'
    );
    // after the strip, never inside it: the strip holds the photos and nothing else
    const strip = STRIP.exec(html)?.[1] ?? "";
    expect(strip).not.toContain("gallery-count");
  });

  it("have no count with one photo, and no strip at all without photos", async () => {
    const one = await detail({ ...product, media: [photo("a1")] });
    expect(one).not.toContain("gallery-count");
    const none = await detail({ ...product, media: [] });
    expect(none).not.toContain("gallery-count");
    expect(none).not.toContain("<img");
  });

  it("a product with no photo gets a neutral block with the first letter of the name", async () => {
    const html = await detail({ ...product, media: [], name: "  ébano" });
    expect(html).toContain(
      '<div aria-hidden="true" class="photo-empty"><span>É</span></div>'
    );
    expect(await detail(product)).not.toContain("photo-empty");
  });

  it("falls back to the picture icon when the name has no letter to show", async () => {
    const html = await detail({ ...product, media: [], name: "   " });
    expect(html).toContain('class="photo-empty"');
    expect(html).toContain("<svg");
  });
});

describe("the card of the store (CFG-47, CFG-50)", () => {
  it("puts the photo, or its placeholder, in a box that clips it, inside the link", async () => {
    const html = await store();
    const media =
      html.match(
        /<span class="card-media">[\s\S]*?<\/span>(?=<span class="card-name">)/g
      ) ?? [];
    expect(media).toHaveLength(2);
    expect(media[0]).toContain('class="card-image"');
    expect(media[1]).toContain('class="card-image-empty"');
  });
});

describe("the contacts of the store stay as buttons of the header (CFG-59)", () => {
  it("shows both, and the header is the same element as before", async () => {
    const html = await store();
    expect(html).toContain('<header class="store-header">');
    expect(links(html).filter((tag) => tag.includes("btn-sm"))).toHaveLength(2);
  });
});
