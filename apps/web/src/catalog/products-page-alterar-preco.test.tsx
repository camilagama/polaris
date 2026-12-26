// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const readPlan = vi.fn();
const getVariants = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      getVariants: (input: unknown) => getVariants(input),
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
const VARIANT_ID = "0199c2d0-0000-7000-8000-000000000031";
const PRICE = "Preço de tabela · Variante padrão";
const MENU = "Mais ações para Jaqueta";

const product: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  variants: [{ listPrice: "50.00", sku: null, values: [] }],
  version: 1,
};

const configuration = {
  configured: false,
  optionValues: [],
  productId: product.id,
  productVersion: 1,
  variants: [
    {
      id: VARIANT_ID,
      isDefault: true,
      listPrice: "50.00",
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

let answerVariants: () => Promise<void>;

beforeEach(() => {
  productList.mockReset();
  productList.mockResolvedValue({ products: [product] });
  categoryList.mockReset();
  categoryList.mockResolvedValue({ categories: [] });
  readPlan.mockReset();
  readPlan.mockRejectedValue(new Error("no plan"));
  getVariants.mockReset();
  getVariants.mockImplementation(
    () =>
      new Promise((resolve) => {
        answerVariants = async () => {
          await act(async () => resolve(configuration));
          await act(
            () => new Promise<void>((done) => window.setTimeout(done, 0))
          );
        };
      })
  );
  window.history.replaceState(null, "", "/products");
});

afterEach(cleanup);

async function openFromMenu(item: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: MENU }));
  await user.click(screen.getByRole("menuitem", { name: item }));
  await screen.findByRole("dialog");
  const tab = screen.getByRole("tab", { name: "Variantes" });
  await waitFor(() => expect(document.activeElement).toBe(tab));
  expect(tab.getAttribute("aria-selected")).toBe("true");
  return { tab, user };
}

async function close(user: ReturnType<typeof userEvent.setup>) {
  // the footer's button has the same name: this is the ×, the last in the dialog
  const cross = screen.getAllByRole("button", { name: "Fechar" }).at(-1);
  await user.click(cross as HTMLElement);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: MENU })
    )
  );
}

function renderPage() {
  render(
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

describe("Produtos: Alterar preço pelo menu do produto", () => {
  it("abre em Variantes, leva o foco ao preço e, ao fechar, devolve ao menu", async () => {
    renderPage();
    const { user } = await openFromMenu("Alterar preço");

    await answerVariants();

    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: PRICE })
    );
    await close(user);
  });

  it("Variantes continua abrindo com o foco na aba, também depois de um Alterar preço", async () => {
    renderPage();
    const first = await openFromMenu("Alterar preço");
    await answerVariants();
    await close(first.user);

    const { tab } = await openFromMenu("Variantes");
    await answerVariants();

    expect(screen.getByRole("textbox", { name: PRICE })).toBeTruthy();
    expect(document.activeElement).toBe(tab);
  });

  it("o pedido do preço não sobra para a abertura seguinte pela linha", async () => {
    renderPage();
    const first = await openFromMenu("Alterar preço");
    await answerVariants();
    await close(first.user);

    await first.user.click(
      screen.getByRole("button", { name: "Editar Jaqueta" })
    );
    const tab = await screen.findByRole("tab", { name: "Variantes" });
    await first.user.click(tab);
    await answerVariants();

    expect(screen.getByRole("textbox", { name: PRICE })).toBeTruthy();
    expect(document.activeElement).toBe(tab);
  });
});
