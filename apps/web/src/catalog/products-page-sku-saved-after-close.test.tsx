// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const setVariantSku = vi.fn();
const SKU_FIELD = /^SKU/;

const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId: "org_1",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  variants: [{ listPrice: null, sku: null, values: [] }],
  version: 1,
};

const configuration = {
  configured: false,
  options: [],
  productId: jacket.id,
  productVersion: 1,
  variants: [
    {
      id: "v0",
      isDefault: true,
      listPrice: null,
      position: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      getVariants: () => Promise.resolve(configuration),
      list: () => Promise.resolve({ products: [jacket] }),
      setVariantSku: (input: unknown) => setVariantSku(input),
    },
  },
}));

vi.mock("./product-media-panel", () => ({
  ProductMediaPanel: () => <p>Imagens do produto</p>,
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
  setVariantSku.mockReset();
});

describe("SKU salvo com o produto já fechado", { timeout: 30_000 }, () => {
  it("a resposta que chega depois de fechar não deixa o SKU como trabalho não enviado", async () => {
    let answerSave = (): void => undefined;
    setVariantSku.mockReturnValue(
      new Promise((resolve) => {
        answerSave = () =>
          resolve({
            changed: true,
            configuration: {
              ...configuration,
              productVersion: 2,
              variants: [{ ...configuration.variants[0], sku: "JQ-1" }],
            },
            product: { ...jacket, version: 2 },
          });
      })
    );
    render(
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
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
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Variantes" })
    );
    await user.type(
      await screen.findByRole("textbox", { name: SKU_FIELD }),
      "JQ-1"
    );
    await user.click(screen.getByRole("button", { name: "Salvar SKU" }));
    const footer = document.querySelector<HTMLElement>(
      '[data-slot="dialog-footer"]'
    );
    await user.click(
      within(footer as HTMLElement).getByRole("button", { name: "Fechar" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(hasUnsentWork()).toBe(true);

    await act(async () => answerSave());

    await waitFor(() => expect(hasUnsentWork()).toBe(false));
    expect(setVariantSku).toHaveBeenCalledTimes(1);
  });
});
