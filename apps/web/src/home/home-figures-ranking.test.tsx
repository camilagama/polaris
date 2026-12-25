// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThumbnailLoaderProvider } from "../catalog/product-thumbnail";
import { ThumbnailCache } from "../catalog/thumbnail-cache";
import { ThumbnailLoader } from "../catalog/thumbnail-queue";
import { TopProductsBlock } from "./home-figures";

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const coverOf = (index: number) =>
  `0199c2d0-0000-7000-8000-0000000000c${index}`;

const product = (index: number, netSales = "900.00") => ({
  coverAssetId: coverOf(index),
  deleted: false,
  name: `Produto ${index}`,
  netSales,
  productId: `0199c2d0-0000-7000-8000-0000000000b${index}`,
  quantity: 2,
});

/** A loader over a server that answers every capa asked for, keeping what each request asked. */
function loaderOf(requests: string[][]) {
  const cache = new ThumbnailCache({
    createUrl: () => "blob:https://polaris.test/capa",
    disk: null,
    now: () => 0,
    revokeUrl: () => undefined,
  });
  return new ThumbnailLoader({
    cache,
    isOnline: () => true,
    organizationId: "org-1",
    random: () => 0.5,
    schedule: () => () => undefined,
    subscribeOnline: () => () => undefined,
    transport: ({ ids }) => {
      requests.push([...ids]);
      return Promise.resolve({
        items: new Map(
          ids.map((id) => [id, new Blob(["webp"], { type: "image/webp" })])
        ),
        kind: "ok" as const,
      });
    },
  });
}

/** A screen where only the first line of the ranking is in sight. */
function onlyFirstLineInSight() {
  let seen = 0;
  class FirstOnly {
    private readonly report: IntersectionObserverCallback;
    constructor(report: IntersectionObserverCallback) {
      this.report = report;
    }
    disconnect() {
      // the fake keeps nothing to let go of
    }
    observe(target: Element) {
      seen += 1;
      this.report(
        [{ isIntersecting: seen === 1, target } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver
      );
    }
    unobserve() {
      // the fake keeps nothing to let go of
    }
  }
  vi.stubGlobal("IntersectionObserver", FirstOnly);
}

const lines = () => [...document.querySelectorAll("[data-top-line]")];

beforeEach(() => {
  hiddenValues.hidden = false;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Mais vendidos: a barra de quem teve mais devolução que venda", () => {
  it("fica vazia com a venda líquida abaixo de zero", () => {
    render(
      <TopProductsBlock
        products={[product(1, "100.00"), product(2, "-20.00")]}
        salesCount={3}
      />
    );
    const bars = [...document.querySelectorAll<HTMLElement>("[data-top-bar]")];
    expect(bars.map((bar) => bar.style.width)).toEqual(["100%", "0%"]);
  });
});

describe("Mais vendidos com um produto só", () => {
  it("mostra a foto dele", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    render(
      <ThumbnailLoaderProvider loader={loaderOf([])}>
        <TopProductsBlock products={[product(1)]} salesCount={1} />
      </ThumbnailLoaderProvider>
    );
    await waitFor(() =>
      expect(lines()[0]?.querySelector("img")?.getAttribute("src")).toBe(
        "blob:https://polaris.test/capa"
      )
    );
  });
});

describe("Mais vendidos: o pedido das fotos", () => {
  it("a foto da linha à vista leva no mesmo pedido as das linhas de baixo", async () => {
    onlyFirstLineInSight();
    const requests: string[][] = [];
    render(
      <ThumbnailLoaderProvider loader={loaderOf(requests)}>
        <TopProductsBlock
          products={[product(1), product(2), product(3)]}
          salesCount={6}
        />
      </ThumbnailLoaderProvider>
    );
    await waitFor(() => expect(requests.length).toBeGreaterThan(0));
    expect(requests).toEqual([[coverOf(1), coverOf(2), coverOf(3)]]);
  });
});

describe("Mais vendidos com os valores escondidos", () => {
  it.each([
    ["um produto", [product(1)]],
    ["dois produtos", [product(1), product(2, "450.00")]],
  ])("com %s nenhuma linha mostra o valor", (_name, products) => {
    hiddenValues.hidden = true;
    render(<TopProductsBlock products={products} salesCount={2} />);
    expect(lines()).toHaveLength(products.length);
    for (const line of lines()) {
      const value = line.querySelector("[data-top-value]")?.textContent ?? "";
      expect(value).toContain("••••");
      expect(value).not.toContain(",00");
    }
  });
});
