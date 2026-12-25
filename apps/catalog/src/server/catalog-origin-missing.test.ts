import { isNotFound } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CONNECTION = "postgresql://catalog:s3cret-pass@db.internal/neondb";
const SLUG = "loja-da-ana";
const PRODUCT_ID = "0199c2d0-0000-7000-8000-0000000000bb";

const mocks = vi.hoisted(() => ({
  env: {} as {
    CATALOG_HYPERDRIVE?: { connectionString: string };
  },
  reader: { product: vi.fn(), products: vi.fn(), profile: vi.fn() },
  withPublicCatalog: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: mocks.env }));
vi.mock("@polaris/db/public-catalog-reader", () => ({
  withPublicCatalog: mocks.withPublicCatalog,
}));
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

const PAGES = [
  ["the store page", () => getStore({ data: { slug: SLUG } })],
  [
    "the product page",
    () => getProduct({ data: { productId: PRODUCT_ID, slug: SLUG } }),
  ],
] as const;

const rejection = (answer: Promise<unknown>): Promise<unknown> =>
  answer.then(
    () => {
      throw new Error("expected the request to be refused");
    },
    (error: unknown) => error
  );

const logSpy = () =>
  vi.spyOn(console, "error").mockImplementation(() => undefined);

beforeEach(() => {
  vi.stubEnv("DEV", false);
  mocks.env.CATALOG_HYPERDRIVE = { connectionString: CONNECTION };
  mocks.reader.profile.mockResolvedValue({ name: "Loja da Ana", slug: SLUG });
  mocks.reader.products.mockResolvedValue({ next: null, products: [] });
  mocks.reader.product.mockResolvedValue({ id: PRODUCT_ID, name: "Caneca" });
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

describe("a deploy without the canonical origin", () => {
  it.each(PAGES)(
    "logs why %s failed and gives the visitor the generic error",
    async (_name, ask) => {
      const log = logSpy();

      const error = await rejection(ask());

      expect(isNotFound(error)).toBe(false);
      expect((error as Error).message).toBe("catalog_unavailable");
      expect(log).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          errorClass: "Error",
          errorCode: "catalog_origin_missing",
          event: "catalog_read_failed",
        })
      );
      const logged = JSON.stringify(log.mock.calls);
      for (const private_ of [SLUG, PRODUCT_ID, "s3cret-pass", "db.internal"]) {
        expect(logged).not.toContain(private_);
      }
    }
  );

  it.each(PAGES)(
    "still says %s of a store that does not exist is not found",
    async (_name, ask) => {
      const log = logSpy();
      mocks.reader.profile.mockResolvedValue(null);

      expect(isNotFound(await rejection(ask()))).toBe(true);
      expect(log).not.toHaveBeenCalled();
    }
  );
});
