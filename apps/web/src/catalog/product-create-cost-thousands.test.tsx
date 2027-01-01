// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, configure, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      ...api,
      getVariants: () => Promise.resolve({ variants: [] }),
    },
  },
}));

vi.mock("../lib/list-return", () => ({
  useListReturn: () => ({
    opening: null,
    remember: () => undefined,
    rememberOnLink: () => undefined,
  }),
  useScrollBackOnce: () => undefined,
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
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

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const NAME_FIELD = /Nome do produto/;
const QUANTITY_FIELD = /Quantos você tem agora/;
const COST_FIELD = /Custo de cada unidade/;
const PHRASE = "Digite sem ponto de milhar. Ex.: 1234,50.";

async function submitNewProduct(unitCost: string) {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  await user.click(
    (
      await screen.findAllByRole("button", { name: "Novo produto" })
    )[0] as Element
  );
  await user.type(
    await screen.findByRole("textbox", { name: NAME_FIELD }),
    "Bolsa"
  );
  await user.type(screen.getByRole("textbox", { name: QUANTITY_FIELD }), "2");
  await user.type(screen.getByRole("textbox", { name: COST_FIELD }), unitCost);
  await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  api.list.mockReset().mockResolvedValue({ products: [] });
  api.create.mockReset().mockResolvedValue({
    id: "0199c2d0-0000-7000-8000-000000000031",
    name: "Bolsa",
    organizationId: ORGANIZATION.id,
    status: "active",
    version: 1,
  } as ProductReadModel);
});

afterEach(cleanup);

describe("cadastro de produto com custo do estoque inicial", () => {
  it("com 4.500 diz a frase e não cria produto", async () => {
    await submitNewProduct("4.500");

    expect(await screen.findByText(PHRASE)).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("com 4500,00 cria com o custo digitado", async () => {
    await submitNewProduct("4500,00");

    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    expect(api.create.mock.calls[0]?.[0]).toMatchObject({
      initialStock: { quantity: 2, unitCost: "4500.00" },
    });
  });
});
