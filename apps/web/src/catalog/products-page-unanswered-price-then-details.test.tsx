// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getVariants: vi.fn(),
  list: vi.fn(),
  setVariantListPrice: vi.fn(),
  setVariantSku: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: api,
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const jacket: ProductReadModel = {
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
  version: 1,
};
const shirt: ProductReadModel = {
  ...jacket,
  id: "0199c2d0-0000-7000-8000-000000000022",
  name: "Camisa",
};
const saved: ProductReadModel = { ...jacket, name: "Casaco", version: 2 };

const LEFT = "“Casaco” mudou em outro aparelho e saiu desta lista.";
const NOT_SAVED = /não foram salvas/;
const MAY_BE_SAVED = /Pode ter sido salva/;
const NAME_FIELD = /Nome do produto/;

const configuration = {
  configured: true,
  options: [],
  productId: jacket.id,
  productVersion: 1,
  variants: [
    {
      id: `${jacket.id}-v1`,
      isDefault: true,
      listPrice: null,
      position: 1,
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

beforeEach(() => {
  api.list.mockResolvedValue({ products: [jacket, shirt] });
  api.getVariants.mockResolvedValue(configuration);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe.each([
  {
    button: "Salvar preço",
    field: /^Preço de tabela ·/,
    mock: api.setVariantListPrice,
    name: "preço",
    typed: "61,90",
  },
  {
    button: "Salvar SKU",
    field: /^SKU ·/,
    mock: api.setVariantSku,
    name: "SKU",
    typed: "JAQ-01",
  },
])("$name sem resposta e os Dados salvos depois", (kind) => {
  it("o produto sai da lista: não diz que não foram salvas, e o 'pode ter sido salva' fica na tela", async () => {
    const user = userEvent.setup();
    render(
      <StaticOrganizationProvider
        organization={{
          id: organizationId,
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        }}
      >
        <TabPanelScope>
          <ProductsPage />
        </TabPanelScope>
      </StaticOrganizationProvider>
    );
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("tab", { name: "Variantes" }));
    await user.type(
      await screen.findByRole("textbox", { name: kind.field }),
      kind.typed
    );
    kind.mock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: kind.button }));
    await screen.findByText(MAY_BE_SAVED);

    await user.click(screen.getByRole("tab", { name: "Dados" }));
    const name = screen.getByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");
    api.update.mockResolvedValueOnce({ changed: true, product: saved });
    // with a send unanswered the save reads the product first; the read of the list after it waits for the test
    let listWithoutIt = (): void => undefined;
    api.list
      .mockResolvedValueOnce({ products: [jacket, shirt] })
      .mockReturnValueOnce(
        new Promise((done) => {
          listWithoutIt = () => done({ products: [shirt] });
        })
      );
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(
      `Produto “Casaco” atualizado. Falta tocar em ${kind.button} na aba Variantes.`
    );

    await act(async () => listWithoutIt());

    await screen.findByText(LEFT);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(MAY_BE_SAVED);
  });
});
