import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
  PublicCatalogReader,
} from "@polaris/db/public-catalog-reader";

/**
 * Stands in for @polaris/db/public-catalog-reader in the "fixture-data" build of the browser tests (see
 * vite.config.ts): the same four reads, over a few stores kept in memory, so the pages of a store with
 * products are rendered by the real Worker without a database. Never part of a deployed build.
 */

const HORIZONTE: PublicCatalogProfile = {
  description:
    "Roupas e acessórios no centro de Santarém. Retirada na loja ou entrega combinada pelo WhatsApp.",
  instagram: "polaris_teste_fixture",
  name: "Loja Horizonte",
  slug: "loja-horizonte",
  whatsapp: "5511000000000",
};

const SEM_CONTATO: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: "Loja sem contato",
  slug: "sem-contato",
  whatsapp: null,
};

const VAZIA: PublicCatalogProfile = {
  description: "Em breve.",
  instagram: null,
  name: "Loja vazia",
  slug: "vazia",
  whatsapp: null,
};

/** A store whose texts are as long as the rules allow, with words nobody can break at a space. */
const NOME_LONGO: PublicCatalogProfile = {
  description: `Veja tudo em https://exemplo.com.br/${"catalogo-completo-".repeat(8)} e fale com a gente.`,
  instagram: "polaris_teste_nome_longo",
  name: "Loja de Artigos Diversos para Casa, Jardim, Escritório e Presentes Criativos",
  slug: "nome-longo",
  whatsapp: "5511000000000",
};

/** A store name of 60 characters: it does not fit the "Voltar" link of the product page at 360 px (P-22). */
export const NOME_60_LETRAS =
  "Casa Horizonte de Roupas, Calçados e Acessórios para Família";

const NOME_60: PublicCatalogProfile = {
  description: null,
  instagram: null,
  name: NOME_60_LETRAS,
  slug: "nome-60",
  whatsapp: "5511000000000",
};

/** One product, shown alone: no photo, and a single variant with no label, so the page shows its price and no list. */
const POUCO: PublicCatalogProfile = {
  description: "Catálogo de teste com um produto só.",
  instagram: null,
  name: "Loja Pequena",
  slug: "pouco",
  whatsapp: "5511000000000",
};

/** A store with an Instagram and no WhatsApp: the product page asks there. */
const SO_INSTAGRAM: PublicCatalogProfile = {
  description: null,
  instagram: "polaris_teste_so_instagram",
  name: "Loja só Instagram",
  slug: "so-instagram",
  whatsapp: null,
};

/** A store of two pages of products, to walk "Próxima página" and "Voltar ao início". */
const PAGINADA: PublicCatalogProfile = {
  description: "Duas páginas de produtos.",
  instagram: null,
  name: "Loja Paginada",
  slug: "paginada",
  whatsapp: "5511000000000",
};

/** Descriptions typed in several lines, with a blank one: the store and its only product. */
export const STORE_DESCRIPTION_LINES =
  "Medidas: P, M e G\nCores: preto e branco\n\nEntrega só no centro.";
export const PRODUCT_DESCRIPTION_LINES =
  "Tecido: algodão\nTamanhos: P a GG\n\nLavar do avesso.";

const LINHAS: PublicCatalogProfile = {
  description: STORE_DESCRIPTION_LINES,
  instagram: "polaris_teste_linhas",
  name: "Loja Linhas",
  slug: "linhas",
  whatsapp: "5511000000000",
};

/** A store whose read always fails: the visitor sees "Catálogo indisponível". */
const QUEBRADA_SLUG = "quebrada";

const id = (n: number) =>
  `0199a0a0-0000-7000-8000-${String(n).padStart(12, "0")}`;

/** The id of the product the browser tests open: three photos, four variants, one without a price. */
export const PRODUCT_WITH_PHOTOS = id(1);
/** One photo and a long name with characters that break a careless link. */
export const PRODUCT_WITH_ONE_PHOTO = id(2);
/** A name of 300 characters with no space, and a variant label of 60. */
export const PRODUCT_WITH_LONG_TEXT = id(4);
/** No photo, every variant without a price. */
export const PRODUCT_WITHOUT_PHOTO = id(3);

/** The only product of the small store: a single variant with no label and a price. */
export const PRODUCT_WITHOUT_VARIATION = id(5);
/** The only product of the store whose descriptions have several lines. */
export const PRODUCT_WITH_LINES = id(6);
/** The cursor between the two pages of the paginated store. */
export const SECOND_PAGE_CURSOR = id(900);

const photo = (assetId: string) => ({ assetId, height: 640, width: 640 });

const PRODUCTS: PublicCatalogProduct[] = [
  {
    description:
      "Algodão penteado, gola redonda. Tamanhos P a GG. Lavar do avesso.",
    id: PRODUCT_WITH_PHOTOS,
    media: [photo(id(101)), photo(id(102)), photo(id(103))],
    name: "Camiseta básica",
    variants: [
      { id: id(201), label: "Branca · P", price: "49.90" },
      { id: id(202), label: "Branca · M", price: "49.90" },
      { id: id(203), label: "Preta · M", price: "54.90" },
      { id: id(204), label: "Preta · G", price: null },
    ],
  },
  {
    description: null,
    id: PRODUCT_WITH_ONE_PHOTO,
    media: [photo(id(104))],
    name: `Camisa "Tom & Jerry" #1 🎉 ${"edição limitada ".repeat(20).trim()}`,
    variants: [{ id: id(205), label: null, price: "139.90" }],
  },
  {
    description: "x".repeat(280),
    id: PRODUCT_WITH_LONG_TEXT,
    media: [photo(id(105))],
    name: "N".repeat(300),
    variants: [{ id: id(208), label: "L".repeat(60), price: "10.00" }],
  },
  {
    description: "Sem foto ainda.",
    id: PRODUCT_WITHOUT_PHOTO,
    media: [],
    name: "Boné aba reta",
    variants: [
      { id: id(206), label: "Preto", price: null },
      { id: id(207), label: "Cinza", price: null },
    ],
  },
];

const POUCO_PRODUCT: PublicCatalogProduct = {
  description: null,
  id: PRODUCT_WITHOUT_VARIATION,
  media: [],
  name: "Camiseta Teste Revisão UI",
  variants: [{ id: id(209), label: null, price: "49.90" }],
};

const LINHAS_PRODUCT: PublicCatalogProduct = {
  description: PRODUCT_DESCRIPTION_LINES,
  id: PRODUCT_WITH_LINES,
  media: [],
  name: "Camiseta de linhas",
  variants: [{ id: id(210), label: null, price: "49.90" }],
};

/** The names of the grid beyond the three above, so the page has the weight of a real store. */
const EXTRA = [
  ["Cinto de couro", "79.90"],
  ["Meia esportiva (par)", "12.50"],
  ["Tênis casual", "219.00"],
  ["Mochila 20 L", "129.00"],
  ["Camisa polo", "89.90"],
] as const;

const summaryOf = (product: PublicCatalogProduct) => {
  const prices = product.variants.flatMap((variant) =>
    variant.price === null ? [] : [Number(variant.price)]
  );
  return {
    coverAssetId: product.media[0]?.assetId ?? null,
    description: product.description,
    id: product.id,
    name: product.name,
    priceFrom: prices.length === 0 ? null : Math.min(...prices).toFixed(2),
  };
};

const horizonteProducts: PublicCatalogPage["products"] = [
  ...PRODUCTS.map(summaryOf),
  ...EXTRA.map(([name, price], index) => ({
    coverAssetId: index % 2 === 0 ? id(110 + index) : null,
    description: null,
    id: id(10 + index),
    name,
    priceFrom: price,
  })),
];

/** The pages behind the extra cards: the second page of the paginated store is made of them. */
const EXTRA_PRODUCTS: PublicCatalogProduct[] = EXTRA.map(
  ([name, price], index) => ({
    description: null,
    id: id(10 + index),
    media: [],
    name,
    variants: [{ id: id(220 + index), label: null, price }],
  })
);

/** The pages of the paginated store: the first four products and then the rest. */
const PAGE_SIZE_OF_PAGINADA = 4;

const STORES: Record<
  string,
  { products: PublicCatalogPage["products"]; profile: PublicCatalogProfile }
> = {
  linhas: { products: [summaryOf(LINHAS_PRODUCT)], profile: LINHAS },
  "loja-horizonte": { products: horizonteProducts, profile: HORIZONTE },
  "nome-longo": { products: horizonteProducts, profile: NOME_LONGO },
  "nome-60": { products: horizonteProducts, profile: NOME_60 },
  paginada: { products: horizonteProducts, profile: PAGINADA },
  pouco: { products: [summaryOf(POUCO_PRODUCT)], profile: POUCO },
  "sem-contato": { products: horizonteProducts, profile: SEM_CONTATO },
  "so-instagram": { products: horizonteProducts, profile: SO_INSTAGRAM },
  vazia: { products: [], profile: VAZIA },
};

const reader: PublicCatalogReader = {
  media: () => Promise.resolve(null),
  product: (slug, productId) =>
    Promise.resolve(
      STORES[slug]
        ? ([...PRODUCTS, ...EXTRA_PRODUCTS, POUCO_PRODUCT, LINHAS_PRODUCT].find(
            (product) => product.id === productId
          ) ?? null)
        : null
    ),
  products: (slug, options) => {
    const store = STORES[slug];
    if (!store) {
      return Promise.resolve(null);
    }
    if (slug === "paginada") {
      const second = options?.after === SECOND_PAGE_CURSOR;
      return Promise.resolve({
        next: second ? null : SECOND_PAGE_CURSOR,
        products: second
          ? store.products.slice(PAGE_SIZE_OF_PAGINADA)
          : store.products.slice(0, PAGE_SIZE_OF_PAGINADA),
      });
    }
    return Promise.resolve({ next: null, products: store.products });
  },
  profile: (slug) =>
    slug === QUEBRADA_SLUG
      ? Promise.reject(new Error("fixture_read_failed"))
      : Promise.resolve(STORES[slug]?.profile ?? null),
};

export function withPublicCatalog<T>(
  _connectionString: string,
  operation: (catalog: PublicCatalogReader) => Promise<T>
): Promise<T> {
  return operation(reader);
}
