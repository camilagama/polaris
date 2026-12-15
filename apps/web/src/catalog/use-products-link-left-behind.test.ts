// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProductsLink } from "./use-products-link";

const listProducts = vi.fn();

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: {
      list: (input: unknown, options: unknown) => listProducts(input, options),
    },
  },
}));

const ORG = "org-a";
const OTHER_ORG = "org-b";
const PRODUCT_ID = "0199c2d0-0000-7000-8000-000000000021";

const product = {
  id: PRODUCT_ID,
  status: "active",
} as unknown as ProductReadModel;
const transient = () => new ORPCError("SERVICE_UNAVAILABLE");

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function makeHandlers() {
  return {
    onArchived: vi.fn(),
    onImport: vi.fn(),
    onNew: vi.fn(),
    onNotice: vi.fn(),
    onProduct: vi.fn(),
    onReadFailed: vi.fn(),
  };
}

function mount(handlers: ReturnType<typeof makeHandlers>) {
  return renderHook(
    (props: { organizationId: string }) =>
      useProductsLink(null, props.organizationId, handlers),
    { initialProps: { organizationId: ORG } }
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  listProducts.mockReset();
  window.history.replaceState(null, "", `/products?produto=${PRODUCT_ID}`);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/products");
});

describe("useProductsLink: a leitura deixada para trás não tenta de novo", () => {
  it("sair da tela depois da 1ª falha passageira não faz a 2ª chamada", async () => {
    listProducts.mockRejectedValue(transient());
    const handlers = makeHandlers();
    const { unmount } = mount(handlers);
    await settle(0);
    expect(listProducts).toHaveBeenCalledTimes(1);

    unmount();
    await settle(10_000);

    expect(listProducts).toHaveBeenCalledTimes(1);
    expect(handlers.onReadFailed).not.toHaveBeenCalled();
  });

  it("trocar de loja depois da 1ª falha passageira: a leitura da loja antiga não tenta de novo", async () => {
    listProducts
      .mockRejectedValueOnce(transient())
      .mockResolvedValue({ products: [product] });
    const handlers = makeHandlers();
    const { rerender } = mount(handlers);
    await settle(0);

    rerender({ organizationId: OTHER_ORG });
    await settle(10_000);

    expect(listProducts).toHaveBeenCalledTimes(2);
    expect(listProducts.mock.calls[1]?.[0]).toMatchObject({
      organizationId: OTHER_ORG,
    });
    expect(handlers.onProduct).toHaveBeenCalledTimes(1);
  });

  it("a leitura em curso deixada para trás tem o signal cancelado e nenhum erro aparece", async () => {
    listProducts.mockImplementation(
      (_input: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason)
          );
        })
    );
    const handlers = makeHandlers();
    const { unmount } = mount(handlers);
    await settle(0);
    const firstCall = listProducts.mock.calls[0]?.at(1) as
      | { signal: AbortSignal }
      | undefined;
    const signal = firstCall?.signal as AbortSignal;
    expect(signal.aborted).toBe(false);

    unmount();
    await settle(300);

    expect(signal.aborted).toBe(true);
    expect(handlers.onReadFailed).not.toHaveBeenCalled();
    expect(handlers.onNotice).not.toHaveBeenCalled();
  });

  it("sem sair, a 2ª tentativa responde e o painel do produto abre", async () => {
    listProducts
      .mockRejectedValueOnce(transient())
      .mockResolvedValue({ products: [product] });
    const handlers = makeHandlers();
    mount(handlers);

    await settle(10_000);

    expect(listProducts).toHaveBeenCalledTimes(2);
    expect(handlers.onProduct).toHaveBeenCalledWith(product, null);
    expect(handlers.onReadFailed).not.toHaveBeenCalled();
  });
});
