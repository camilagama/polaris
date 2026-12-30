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

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));

/** The copy of this device; null is the screen that reads from the server. */
const device = vi.hoisted(() => ({ workspace: null as unknown }));

/** The list as it was left, for the screen that opens on "Arquivados"; null is a fresh visit. */
const leftList = vi.hoisted(() => ({ opening: null as unknown }));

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
    opening: leftList.opening,
    remember: () => undefined,
    rememberOnLink: () => undefined,
  }),
  useScrollBackOnce: () => undefined,
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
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
import { toLocalProductRow } from "./local-products";
import { PRODUCT_LIMIT_REACHED } from "./product-errors";
import { ProductsPage } from "./products-page";

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const product = (
  n: number,
  name: string,
  status: "active" | "archived" = "active"
): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000003${n}`,
  name,
  organizationId: ORGANIZATION.id,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const jacket = product(1, "Jaqueta");
const oldShirt = product(2, "Camisa antiga", "archived");

const LINK = { name: "Cadastrar outro" };
const NEW_BUTTON = { name: "Novo produto" };
const NEW_DIALOG = { name: "Novo produto" };
const NAME_FIELD = /Nome do produto/;
const PRICE_FIELD = /Preço de tabela/;
const CREATED = "Produto “Boné” cadastrado.";

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const nameField = () =>
  screen.getByRole("textbox", { name: NAME_FIELD }) as HTMLInputElement;
const priceField = () =>
  screen.getByRole("textbox", { name: PRICE_FIELD }) as HTMLInputElement;

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

/** Fills the open form of a new product and sends it. */
async function fillAndSubmit(user: User, name: string) {
  await user.type(nameField(), name);
  await user.type(priceField(), "49,90");
  await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
}

async function createFromHeader(user: User, name = "Boné") {
  await user.click(await screen.findByRole("button", NEW_BUTTON));
  await screen.findByRole("dialog", NEW_DIALOG);
  await fillAndSubmit(user, name);
  await gone();
}

async function choose(user: User, name: string, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/** A device with its queue and rows: what is created goes to them, with or without a connection. */
function deviceWorkspace(online: boolean) {
  let commands: unknown[] = [];
  const rows = new Map<string, unknown[]>([
    ["products", [toLocalProductRow(jacket)]],
  ]);
  const stores = {
    deviceId: "device-1",
    lease: "lease-1",
    organizationId: ORGANIZATION.id,
    outbox: {
      enqueue: (command: object) => {
        const queued = {
          ...command,
          createdAt: "2026-10-14T12:00:00.000Z",
          rejection: null,
          status: "pending",
        };
        commands = [...commands, queued];
        return Promise.resolve(queued);
      },
      snapshot: () => Promise.resolve({ commands }),
    },
    writer: {
      keys: () => Promise.resolve([]),
      rows: (collection: string) => Promise.resolve(rows.get(collection) ?? []),
      upsert: (collection: string, added: unknown[]) => {
        rows.set(collection, [...(rows.get(collection) ?? []), ...added]);
        return Promise.resolve();
      },
    },
  };
  return {
    dataVersion: 0,
    online,
    runtime: {
      context: () => stores,
      localDataChanged: () => undefined,
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
    stores,
  };
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  device.workspace = null;
  leftList.opening = null;
  window.history.replaceState(null, "", "/products");
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "archived" ? [oldShirt] : [jacket],
    })
  );
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve(product(3, name.trim()))
  );
  api.update.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({
      changed: true,
      product: { ...jacket, name, version: 2 },
    })
  );
  api.archive.mockResolvedValue({
    changed: true,
    product: { ...jacket, status: "archived", version: 2 },
  });
  api.restore.mockResolvedValue({
    changed: true,
    product: { ...oldShirt, status: "active", version: 2 },
  });
});

afterEach(cleanup);

describe("Produtos: Cadastrar outro no aviso de cadastro", () => {
  it.each([
    ["com conexão, direto no servidor", null, CREATED],
    ["com conexão, pela fila", true, "Produto “Boné” guardado. Enviando…"],
    [
      "sem conexão",
      false,
      "Produto “Boné” salvo neste aparelho. Ele será enviado quando a conexão voltar.",
    ],
  ])("%s: o link abre o formulário vazio", async (_case, online, sentence) => {
    device.workspace = online === null ? null : deviceWorkspace(online);
    const user = renderPage();
    await createFromHeader(user);
    expect(screen.getByText(sentence)).toBeTruthy();

    await user.click(screen.getByRole("button", LINK));
    await screen.findByRole("dialog", NEW_DIALOG);

    expect(nameField().value).toBe("");
    expect(priceField().value).toBe("");
    expect(screen.queryByText(sentence)).toBeNull();
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });

  it.each([
    ["Cancelar", (user: User) => user.click(cancelButton())],
    ["Esc", (user: User) => user.keyboard("{Escape}")],
  ])(
    "%s na janela aberta pelo link leva o foco a Novo produto",
    async (_way, close) => {
      const user = renderPage();
      await createFromHeader(user);
      await user.click(screen.getByRole("button", LINK));
      await screen.findByRole("dialog", NEW_DIALOG);

      await close(user);
      await gone();

      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", NEW_BUTTON)
        )
      );
      expect(screen.queryByRole("button", LINK)).toBeNull();
    }
  );

  it("o cadastro feito pelo link traz o link de novo", async () => {
    const user = renderPage();
    await createFromHeader(user);
    await user.click(screen.getByRole("button", LINK));
    await screen.findByRole("dialog", NEW_DIALOG);

    await fillAndSubmit(user, "Meia");
    await gone();

    expect(screen.getByText("Produto “Meia” cadastrado.")).toBeTruthy();
    expect(screen.getByRole("button", LINK)).toBeTruthy();
  });
});

const cancelButton = () => screen.getByRole("button", { name: "Cancelar" });

describe("Produtos: os outros avisos não têm Cadastrar outro", () => {
  it("edição", async () => {
    const user = renderPage();
    await createFromHeader(user);
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );
    await screen.findByRole("dialog");
    await user.type(nameField(), " azul");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await gone();

    expect(screen.getByRole("group").textContent).toContain("Jaqueta azul");
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });

  it("arquivar depois de cadastrar troca o link pelo Desfazer", async () => {
    const user = renderPage();
    await createFromHeader(user);
    expect(screen.getByRole("button", LINK)).toBeTruthy();

    await choose(user, "Jaqueta", "Arquivar");

    expect(
      await screen.findByText("Produto “Jaqueta” arquivado.")
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desfazer" })).toBeTruthy();
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });

  it("restaurar pelo Desfazer", async () => {
    const user = renderPage();
    await createFromHeader(user);
    await choose(user, "Jaqueta", "Arquivar");

    await user.click(await screen.findByRole("button", { name: "Desfazer" }));

    expect(
      await screen.findByText("Produto “Camisa antiga” restaurado.")
    ).toBeTruthy();
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });
});

describe("Produtos: Cadastrar outro e o botão de cadastrar", () => {
  it("no limite do plano, o link abre o formulário e o envio é recusado como pelo botão", async () => {
    const user = renderPage();
    await createFromHeader(user);
    api.create.mockRejectedValue(
      Object.assign(new Error("limit"), {
        code: "CONFLICT",
        data: { reason: "entitlement_limit_reached" },
      })
    );

    await user.click(screen.getByRole("button", LINK));
    await screen.findByRole("dialog", NEW_DIALOG);
    await fillAndSubmit(user, "Meia");

    expect(await screen.findByText(PRODUCT_LIMIT_REACHED)).toBeTruthy();
    expect(nameField().value).toBe("Meia");
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });

  it("na aba Arquivados, sem o botão, o aviso fica só com a frase", async () => {
    leftList.opening = { filter: "archived", query: "", scrollY: 0 };
    window.history.replaceState(null, "", "/products?novo=1");
    const user = renderPage();
    await screen.findByRole("dialog", NEW_DIALOG);

    await fillAndSubmit(user, "Boné");
    await gone();

    expect(screen.getByText(CREATED)).toBeTruthy();
    expect(screen.queryByRole("button", NEW_BUTTON)).toBeNull();
    expect(screen.queryByRole("button", LINK)).toBeNull();
  });
});
