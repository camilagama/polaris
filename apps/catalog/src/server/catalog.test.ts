import { isNotFound } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONNECTION = "postgresql://catalog:s3cret-pass@db.internal/neondb";
const ORIGIN = "https://catalogo.example";
const PRODUCT_ID = "0199c2d0-0000-7000-8000-0000000000bb";
const CURSOR = "0199c2d0-0000-7000-8000-0000000000cc";
const PROFILE = { name: "Loja da Ana", slug: "loja-da-ana" };
const PAGE = { next: null, products: [] };
const PRODUCT = { id: PRODUCT_ID, name: "Caneca" };

const mocks = vi.hoisted(() => ({
  env: {} as {
    CATALOG_HYPERDRIVE?: { connectionString: string };
    CATALOG_ORIGIN?: string | undefined;
  },
  reader: { product: vi.fn(), products: vi.fn(), profile: vi.fn() },
  withPublicCatalog: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: mocks.env }));
vi.mock("@polaris/db/public-catalog-reader", () => ({
  withPublicCatalog: mocks.withPublicCatalog,
}));
// a server function as a direct request reaches it: the validator, then the handler
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: (validate: (data: unknown) => unknown) => ({
      handler:
        (handle: (context: { data: unknown }) => Promise<unknown>) =>
        async (request?: { data?: unknown }) =>
          await handle({ data: validate(request?.data) }),
    }),
  }),
}));

const { getProduct, getStore } = await import("./catalog");

const rejection = (answer: Promise<unknown>): Promise<unknown> =>
  answer.then(
    () => {
      throw new Error("expected the request to be refused");
    },
    (error: unknown) => error
  );

beforeEach(() => {
  mocks.env.CATALOG_HYPERDRIVE = { connectionString: CONNECTION };
  mocks.env.CATALOG_ORIGIN = ORIGIN;
  mocks.reader.profile.mockResolvedValue(PROFILE);
  mocks.reader.products.mockResolvedValue(PAGE);
  mocks.reader.product.mockResolvedValue(PRODUCT);
  mocks.withPublicCatalog.mockImplementation(
    async (
      _connection: string,
      operation: (reader: typeof mocks.reader) => Promise<unknown>
    ) => await operation(mocks.reader)
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("the store page", () => {
  it("reads the address in lowercase, 24 products after the cursor, and answers with the configured origin", async () => {
    const answer = await getStore({
      data: { after: CURSOR.toUpperCase(), slug: " Loja-Da-Ana " },
    });

    expect(answer).toEqual({ origin: ORIGIN, page: PAGE, profile: PROFILE });
    expect(mocks.withPublicCatalog).toHaveBeenCalledWith(
      CONNECTION,
      expect.any(Function)
    );
    expect(mocks.reader.profile).toHaveBeenCalledWith("loja-da-ana");
    expect(mocks.reader.products).toHaveBeenCalledWith("loja-da-ana", {
      after: CURSOR,
      limit: 24,
    });
  });

  it("starts at the first page with no cursor or a null one", async () => {
    await getStore({ data: { slug: "loja-da-ana" } });
    await getStore({ data: { after: null, slug: "loja-da-ana" } });

    expect(mocks.reader.products.mock.calls.map(([, page]) => page)).toEqual([
      { after: null, limit: 24 },
      { after: null, limit: 24 },
    ]);
  });
});

describe("the product page", () => {
  it("reads the product of the store, both in lowercase", async () => {
    const answer = await getProduct({
      data: { productId: PRODUCT_ID.toUpperCase(), slug: "Loja-Da-Ana" },
    });

    expect(answer).toEqual({
      origin: ORIGIN,
      product: PRODUCT,
      profile: PROFILE,
    });
    expect(mocks.reader.profile).toHaveBeenCalledWith("loja-da-ana");
    expect(mocks.reader.product).toHaveBeenCalledWith(
      "loja-da-ana",
      PRODUCT_ID
    );
  });
});

describe("what cannot be an address or an ID", () => {
  it.each([
    ["a store with no data", () => getStore()],
    ["an address of another shape", () => getStore({ data: { slug: "A_B" } })],
    ["an address that is not text", () => getStore({ data: { slug: 5 } })],
    [
      "a cursor that is not an ID",
      () => getStore({ data: { after: "1", slug: "loja-da-ana" } }),
    ],
    ["a product with no data", () => getProduct()],
    [
      "a product of an address of another shape",
      () => getProduct({ data: { productId: PRODUCT_ID, slug: "A_B" } }),
    ],
    [
      "a product ID of another shape",
      () => getProduct({ data: { productId: "1", slug: "loja-da-ana" } }),
    ],
  ])("is not found, with no connection opened: %s", async (_name, ask) => {
    expect(isNotFound(await rejection(ask()))).toBe(true);
    expect(mocks.withPublicCatalog).not.toHaveBeenCalled();
  });
});

describe("what a visitor may not see", () => {
  it("is not found for a store that is not shown, and nothing else of it is read", async () => {
    mocks.reader.profile.mockResolvedValue(null);

    const store = await rejection(getStore({ data: { slug: "loja-da-ana" } }));
    const product = await rejection(
      getProduct({ data: { productId: PRODUCT_ID, slug: "loja-da-ana" } })
    );

    expect(isNotFound(store)).toBe(true);
    expect(isNotFound(product)).toBe(true);
    expect(mocks.reader.products).not.toHaveBeenCalled();
    expect(mocks.reader.product).not.toHaveBeenCalled();
  });

  it("is not found when the list or the product of a shown store is hidden", async () => {
    mocks.reader.products.mockResolvedValue(null);
    mocks.reader.product.mockResolvedValue(null);

    const store = await rejection(getStore({ data: { slug: "loja-da-ana" } }));
    const product = await rejection(
      getProduct({ data: { productId: PRODUCT_ID, slug: "loja-da-ana" } })
    );

    expect(isNotFound(store)).toBe(true);
    expect(isNotFound(product)).toBe(true);
  });
});

describe("a failure on our side", () => {
  it("is a generic error for the visitor, logged without the driver's text", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.withPublicCatalog.mockRejectedValue(
      new Error(`password authentication failed for ${CONNECTION}`)
    );

    const error = await rejection(getStore({ data: { slug: "loja-da-ana" } }));

    expect(isNotFound(error)).toBe(false);
    expect((error as Error).message).toBe("catalog_unavailable");
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "catalog_read_failed" })
    );
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("s3cret-pass");
    expect(logged).not.toContain("password authentication failed");
  });
});

describe("the canonical origin", () => {
  it("is never guessed outside local development", async () => {
    mocks.env.CATALOG_ORIGIN = undefined;

    vi.stubEnv("DEV", false);
    const error = await rejection(getStore({ data: { slug: "loja-da-ana" } }));
    expect((error as Error).message).toBe("catalog_unavailable");

    vi.stubEnv("DEV", true);
    const answer = await getStore({ data: { slug: "loja-da-ana" } });
    expect(answer.origin).toBe("http://127.0.0.1:5174");
  });
});
