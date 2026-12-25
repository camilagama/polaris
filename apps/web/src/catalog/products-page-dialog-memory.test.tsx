// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const categoryList = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => categoryList() },
    product: {
      archive: (input: unknown) => archive(input),
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
    },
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
const NAME_FIELD = /Nome do produto/;

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Jaqueta");
const shirt = product(2, "Camisa");

let active: ProductReadModel[] = [];

type User = ReturnType<typeof userEvent.setup>;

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
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const nameValue = () =>
  (screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement).value;

async function closeWithEsc(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function openVariants(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Variantes" }));
  return screen.findByRole("checkbox", { name: "Cor" });
}

const isChecked = (box: HTMLElement) => box.getAttribute("aria-checked");

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Novo produto" }));
  await screen.findByRole("dialog");
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  active = [jacket, shirt];
  categoryList.mockResolvedValue({ categories: [] });
  productList.mockImplementation((input: { status?: string }) =>
    Promise.resolve({ products: input.status === "archived" ? [] : active })
  );
  getVariants.mockResolvedValue({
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
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("o que o diálogo de produto guarda ao fechar", {
  timeout: 30_000,
}, () => {
  it("variantes digitadas voltam no mesmo produto, mas são descartadas ao abrir outro", async () => {
    const user = renderPage();
    await user.click(await openVariants(user, "Jaqueta"));
    await closeWithEsc(user);
    expect(isChecked(await openVariants(user, "Jaqueta"))).toBe("true");
    await closeWithEsc(user);
    await openVariants(user, "Camisa");
    await closeWithEsc(user);

    expect(isChecked(await openVariants(user, "Jaqueta"))).toBe("false");
  });

  it("Cancelar descarta as variantes digitadas", async () => {
    const user = renderPage();
    await user.click(await openVariants(user, "Jaqueta"));
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(isChecked(await openVariants(user, "Jaqueta"))).toBe("false");
  });

  it("o produto novo digitado continua depois de passar pela aba Arquivados", async () => {
    const user = renderPage();
    await openNew(user);
    await user.type(
      screen.getByRole("textbox", { name: NAME_FIELD }),
      "Caneca"
    );
    await closeWithEsc(user);

    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await user.click(screen.getByRole("tab", { name: "Ativos" }));
    await openNew(user);

    expect(nameValue()).toBe("Caneca");
  });

  it("fechado sem mudar nada, reabrir mostra o produto como a lista o tem agora", async () => {
    archive.mockImplementation(() => {
      // the reread that follows the archive brings the rename made on another device
      active = [{ ...jacket, name: "Casaco", version: 2 }];
      return Promise.resolve({
        changed: true,
        product: { ...shirt, status: "archived", version: 2 },
      });
    });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );
    await screen.findByRole("dialog");
    await closeWithEsc(user);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Camisa" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    await user.click(
      await screen.findByRole("button", { name: "Editar Casaco" })
    );

    expect(nameValue()).toBe("Casaco");
  });
});
