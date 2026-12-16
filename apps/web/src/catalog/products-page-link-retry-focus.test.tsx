// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const readPlan = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      getVariants: () => new Promise(() => undefined),
      list: (input: unknown, options?: unknown) => productList(input, options),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const PRODUCT_ID = "0199c2d0-0000-7000-8000-000000000021";
const RETRY = { name: "Tentar novamente" };
const LINK_FAILED = /Não foi possível abrir o produto/;

const product: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: PRODUCT_ID,
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

interface LinkRead {
  answer: (value: unknown) => void;
  fail: () => void;
}

function readsOfTheAddress() {
  const pending: LinkRead[] = [];
  const queue: Array<"fail" | "hold"> = [];
  productList.mockImplementation((input: { status: string }) => {
    if (input.status !== "all") {
      return Promise.resolve({ products: [product] });
    }
    if (queue.shift() === "fail") {
      return Promise.reject(new Error("falha"));
    }
    return new Promise((resolve, reject) => {
      pending.push({
        answer: resolve,
        fail: () => reject(new Error("falha")),
      });
    });
  });
  return {
    failNext: () => queue.push("fail"),
    holdNext: () => queue.push("hold"),
    last: () => pending.at(-1) as LinkRead,
  };
}

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ProductsPage />
    </StaticOrganizationProvider>
  );
}

const titleOf = () =>
  screen.getByRole("heading", { level: 1, name: "Produtos" });

beforeEach(() => {
  productList.mockReset();
  categoryList.mockReset();
  readPlan.mockReset();
  categoryList.mockResolvedValue({ categories: [] });
  readPlan.mockRejectedValue(new Error("no plan"));
  window.history.replaceState(null, "", `/products?produto=${PRODUCT_ID}`);
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/products");
});

describe("Produtos: o foco depois de Tentar novamente do produto do endereço", () => {
  it("leva o foco ao título durante a leitura", async () => {
    const user = userEvent.setup();
    const reads = readsOfTheAddress();
    reads.failNext();
    reads.holdNext();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    await waitFor(() => expect(document.activeElement).toBe(titleOf()));
    expect(titleOf().getAttribute("tabindex")).toBe("-1");
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });

  it("volta o foco ao aviso quando a leitura falha de novo", async () => {
    const user = userEvent.setup();
    const reads = readsOfTheAddress();
    reads.failNext();
    reads.holdNext();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);
    await waitFor(() => expect(document.activeElement).toBe(titleOf()));

    await act(async () => reads.last().fail());

    const notice = await screen.findByRole("group", { name: LINK_FAILED });
    await waitFor(() => expect(document.activeElement).toBe(notice));
  });

  it("abre o diálogo do produto com o foco dentro dele quando a leitura acha o produto", async () => {
    const user = userEvent.setup();
    const reads = readsOfTheAddress();
    reads.failNext();
    reads.holdNext();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);
    await waitFor(() => expect(document.activeElement).toBe(titleOf()));

    await act(async () => reads.last().answer({ products: [product] }));

    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    );
  });

  it("não mexe no foco de quem já foi para a busca", async () => {
    const reads = readsOfTheAddress();
    reads.failNext();
    reads.holdNext();
    renderPage();

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const search = screen.getByRole("searchbox", { name: "Buscar produto" });
    act(() => search.focus());
    act(() => retry.click());

    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(search);
  });
});
