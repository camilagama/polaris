// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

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
import { productErrorMessage } from "./product-errors";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";

function product(
  n: number,
  name: string,
  status: ProductReadModel["status"] = "active"
): ProductReadModel {
  return {
    archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-00000000003${n}`,
    name,
    organizationId,
    status,
    updatedAt: "2026-10-14T12:00:00.000Z",
    variants: [{ listPrice: null, sku: null, values: [] }],
    version: 1,
  };
}

const jacket = product(1, "Jaqueta");
const shirt = product(2, "Camisa");
const archivedJacket = product(1, "Jaqueta", "archived");

interface Held {
  refuse: () => Promise<void>;
  succeed: () => Promise<void>;
}

/** Holds the command of `mock` until the test answers it. */
function hold(mock: typeof api.archive, result: ProductReadModel): Held {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mock.mockReturnValue(
    new Promise((onDone, onFail) => {
      resolve = onDone;
      reject = onFail;
    })
  );
  return {
    refuse: () =>
      act(() => {
        reject(new ORPCError("NOT_FOUND"));
        return Promise.resolve();
      }),
    succeed: () =>
      act(() => {
        resolve({ changed: true, product: result });
        return Promise.resolve();
      }),
  };
}

async function renderPage() {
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
  await screen.findByRole("button", { name: "Mais ações para Camisa" });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const rowOf = (of: ProductReadModel) => button(`Editar ${of.name}`);
const dialog = () => screen.getByRole("dialog");
const field = () =>
  within(dialog()).getByRole<HTMLInputElement>("textbox", {
    name: "Nome do produto",
  });
// `hidden`: the open dialog takes the page out of the accessibility tree
const title = () =>
  screen.getByRole("heading", { hidden: true, name: "Produtos" });
const notice = (name: string) => screen.getByRole("group", { name });

/** Lets the effects and the timers of the dialog and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function rowAction(user: User, of: ProductReadModel, item: string) {
  await user.click(button(`Mais ações para ${of.name}`));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/** The dialog opened by `opener`, with something typed in the name after the cursor was put there. */
async function typeInDialog(user: User, opener: HTMLElement, typed: string) {
  await user.click(opener);
  await screen.findByRole("dialog");
  await waitFor(() => expect(document.activeElement).toBe(field()));
  await user.type(field(), typed);
}

async function close(user: User) {
  await user.click(within(dialog()).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function expectStillTyping(user: User, value: string) {
  expect(document.activeElement).toBe(field());
  await user.keyboard(" cru");
  expect(field().value).toBe(`${value} cru`);
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  api.archive.mockReset();
  api.restore.mockReset();
  api.list.mockReset();
  api.list.mockResolvedValue({ products: [jacket, shirt] });
});

afterEach(cleanup);

describe("Produtos: a resposta chega com a janela de um produto aberta", {
  timeout: 30_000,
}, () => {
  it("o sucesso não tira o foco do campo e o nome digitado fica", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await typeInDialog(user, rowOf(shirt), " azul");
    api.list.mockResolvedValue({ products: [shirt] });

    await answer.succeed();
    await settle();

    await expectStillTyping(user, "Camisa azul");
    expect(dialog().contains(notice("Produto “Jaqueta” arquivado."))).toBe(
      true
    );
  });

  it("a recusa não tira o foco do campo, e o erro aparece na janela", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await typeInDialog(user, rowOf(shirt), " azul");

    await answer.refuse();
    await settle();

    await expectStillTyping(user, "Camisa azul");
    expect(within(dialog()).getByRole("alert").textContent).toBe(
      `Arquivar “Jaqueta”: ${productErrorMessage(new ORPCError("NOT_FOUND"), "archive")}`
    );
  });

  it("o mesmo com o Desfazer", async () => {
    api.archive.mockResolvedValue({ changed: true, product: archivedJacket });
    const answer = hold(api.restore, { ...jacket, version: 3 });
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await user.click(await screen.findByRole("button", { name: "Desfazer" }));
    await typeInDialog(user, rowOf(shirt), " azul");

    await answer.succeed();
    await settle();

    await expectStillTyping(user, "Camisa azul");
  });

  it("ao fechar depois da resposta, o foco volta à linha que abriu", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await typeInDialog(user, rowOf(shirt), " azul");
    api.list.mockResolvedValue({ products: [shirt] });
    await answer.succeed();
    await settle();

    await close(user);
    await settle();

    expect(document.activeElement).toBe(rowOf(shirt));
  });

  it.each(["Ativos", "Arquivados"] as const)(
    "em %s, fechar com a lista ainda sendo relida leva o foco ao título",
    async (tab) => {
      const restoring = tab === "Arquivados";
      const status = restoring ? "archived" : "active";
      const first = product(1, "Jaqueta", status);
      const second = product(2, "Camisa", status);
      api.list.mockResolvedValue({ products: [first, second] });
      const answer = hold(restoring ? api.restore : api.archive, first);
      const user = await renderPage();
      if (restoring) {
        await user.click(screen.getByRole("tab", { name: tab }));
        await screen.findByRole("button", { name: "Mais ações para Camisa" });
      }
      await rowAction(user, first, restoring ? "Restaurar" : "Arquivar");
      await typeInDialog(user, rowOf(second), " azul");
      api.list.mockReturnValue(new Promise(() => undefined));
      await answer.succeed();
      await settle();
      expect(document.activeElement).toBe(field());

      await close(user);
      await settle();

      expect(document.activeElement).toBe(title());
    }
  );

  it("um produto novo devolve o foco a Novo produto", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await typeInDialog(user, button("Novo produto"), "Boné");
    api.list.mockResolvedValue({ products: [shirt] });
    await answer.succeed();
    await settle();
    await expectStillTyping(user, "Boné");

    await close(user);
    await settle();

    expect(document.activeElement).toBe(button("Novo produto"));
  });

  it("sem janela aberta, o foco vai ao aviso", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");

    await answer.succeed();

    await waitFor(() =>
      expect(document.activeElement).toBe(
        notice("Produto “Jaqueta” arquivado.")
      )
    );
  });

  it("com a janela já fechada quando a resposta chega, o foco vai ao aviso", async () => {
    const answer = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await typeInDialog(user, rowOf(shirt), " azul");
    await close(user);

    await answer.succeed();

    await waitFor(() =>
      expect(document.activeElement).toBe(
        notice("Produto “Jaqueta” arquivado.")
      )
    );
  });
});
