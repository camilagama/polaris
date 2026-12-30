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
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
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
import { PHONE_QUERY } from "../lib/breakpoints";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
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
    id: `0199c2d0-0000-7000-8000-00000000006${n}`,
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
const cap = product(3, "Boné");
const oldCoat = product(4, "Casaco", "archived");
const archivedJacket = { ...jacket, status: "archived" as const, version: 2 };

const ARCHIVED = "Produto “Jaqueta” arquivado.";
const GONE = "O produto não existe mais nesta loja.";
const REFUSED = `Arquivar “Jaqueta”: ${GONE}`;

/** Holds the next command of `mock` until the test answers it. */
function hold(mock: typeof api.archive, answered: ProductReadModel) {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mock.mockReturnValueOnce(
    new Promise((onDone, onFail) => {
      resolve = onDone;
      reject = onFail;
    })
  );
  return {
    refuse: (cause: unknown = new ORPCError("NOT_FOUND")) =>
      act(() => {
        reject(cause);
        return Promise.resolve();
      }),
    succeed: () =>
      act(() => {
        resolve({ changed: true, product: answered });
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
const inDialog = (name: string) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
const rowOf = (of: ProductReadModel) =>
  screen.getByRole("button", { name: `Editar ${of.name}` });
const said = (text: string) => screen.queryByText(text);

const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function rowAction(user: User, of: ProductReadModel, item: string) {
  await user.click(button(`Mais ações para ${of.name}`));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

const openEdit = async (user: User) => {
  await user.click(rowOf(shirt));
  await screen.findByRole("dialog");
};

const openNew = async (user: User) => {
  await user.click(button("Novo produto"));
  await screen.findByRole("dialog");
};

const WAYS = {
  Cancelar: (user: User) => user.click(inDialog("Cancelar")),
  Esc: (user: User) => user.keyboard("{Escape}"),
  Fechar: (user: User) => user.click(inDialog("Fechar")),
  voltar: () =>
    act(() => {
      window.history.back();
      return Promise.resolve();
    }),
};

async function close(user: User, way: keyof typeof WAYS) {
  await WAYS[way](user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await settle();
}

configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  stubPhone(false);
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "archived" ? [oldCoat] : [jacket, shirt, cap],
    })
  );
});

/** The step back closes a window only on a phone: each test says which of the two it is. */
function stubPhone(phone: boolean) {
  const matchMedia = window.matchMedia.bind(window);
  vi.stubGlobal("matchMedia", (query: string) => {
    const real = matchMedia(query);
    return query === PHONE_QUERY
      ? Object.defineProperty(real, "matches", {
          configurable: true,
          get: () => phone,
        })
      : real;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  window.history.replaceState(null, "", "/products");
});

const CLOSINGS = [
  ["editar", "Esc", openEdit, () => rowOf(shirt)],
  ["editar", "Fechar", openEdit, () => rowOf(shirt)],
  ["editar", "voltar", openEdit, () => rowOf(shirt)],
  ["editar", "Cancelar", openEdit, () => rowOf(shirt)],
  ["novo produto", "Cancelar", openNew, () => button("Novo produto")],
] as const;

describe.each(CLOSINGS)(
  "Produtos: a resposta chega com a janela de %s aberta, que fecha por %s",
  (_name, way, open, opener) => {
    it("o arquivado continua na página, com o Desfazer", async () => {
      const held = hold(api.archive, archivedJacket);
      const user = await renderPage();
      stubPhone(way === "voltar");
      await rowAction(user, jacket, "Arquivar");
      await open(user);
      await held.succeed();
      await settle();

      await close(user, way);

      expect(said(ARCHIVED)).not.toBeNull();
      expect(button("Desfazer")).toBeTruthy();
      expect(document.activeElement).toBe(opener());
    }, 30_000);

    it("a recusa continua na página", async () => {
      const held = hold(api.archive, archivedJacket);
      const user = await renderPage();
      stubPhone(way === "voltar");
      await rowAction(user, jacket, "Arquivar");
      await open(user);
      await held.refuse();
      await settle();

      await close(user, way);

      expect(said(REFUSED)).not.toBeNull();
      expect(document.activeElement).toBe(opener());
    }, 30_000);
  }
);

describe("Produtos: o erro do formulário sai com a janela", () => {
  async function failSave(user: User) {
    api.update.mockRejectedValue(new ORPCError("NOT_FOUND"));
    await user.type(
      within(screen.getByRole("dialog")).getByRole("textbox", {
        name: "Nome do produto",
      }),
      " azul"
    );
    await user.click(inDialog("Salvar alterações"));
    await within(screen.getByRole("dialog")).findByText(GONE);
  }

  it.each(["Esc", "Fechar", "voltar", "Cancelar"] as const)(
    "fecha por %s e a frase não fica na página",
    async (way) => {
      const user = await renderPage();
      stubPhone(way === "voltar");
      await openEdit(user);
      await failSave(user);

      await close(user, way);

      expect(said(GONE)).toBeNull();
    },
    30_000
  );

  it("o arquivado que chega depois do erro do formulário fica, e o erro sai", async () => {
    const held = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await openEdit(user);
    await failSave(user);
    await held.succeed();
    await settle();

    await close(user, "Cancelar");

    expect(said(GONE)).toBeNull();
    expect(said(ARCHIVED)).not.toBeNull();
  }, 30_000);
});

describe("Produtos: o salvar do formulário depois da resposta não a apaga", () => {
  async function failSaveAfter(user: User) {
    api.update.mockRejectedValue(new ORPCError("NOT_FOUND"));
    await user.type(
      within(screen.getByRole("dialog")).getByRole("textbox", {
        name: "Nome do produto",
      }),
      " azul"
    );
    await user.click(inDialog("Salvar alterações"));
    await within(screen.getByRole("dialog")).findByText(GONE);
  }

  it.each(["Cancelar", "Esc"] as const)(
    "o arquivado volta à página, com o Desfazer, ao fechar por %s",
    async (way) => {
      const held = hold(api.archive, archivedJacket);
      const user = await renderPage();
      await rowAction(user, jacket, "Arquivar");
      await openEdit(user);
      await held.succeed();
      await failSaveAfter(user);

      await close(user, way);

      expect(said(GONE)).toBeNull();
      expect(said(ARCHIVED)).not.toBeNull();
      expect(button("Desfazer")).toBeTruthy();
      expect(document.activeElement).toBe(rowOf(shirt));
    },
    30_000
  );

  it("a recusa da linha também volta", async () => {
    const held = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await openEdit(user);
    await held.refuse();
    await failSaveAfter(user);

    await close(user, "Cancelar");

    expect(said(GONE)).toBeNull();
    expect(said(REFUSED)).not.toBeNull();
    expect(document.activeElement).toBe(rowOf(shirt));
  }, 30_000);
});

describe("Produtos: o que volta à página é o que a linha diz por último", () => {
  const REREAD =
    "Arquivar “Jaqueta”: O produto mudou em outro lugar. A lista foi atualizada.";

  it("a frase relida com a janela aberta volta já relida", async () => {
    const held = hold(api.archive, archivedJacket);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await openEdit(user);
    await held.refuse(new ORPCError("CONFLICT"));
    await within(screen.getByRole("dialog")).findByText(REREAD);

    await close(user, "Cancelar");

    expect(said(REREAD)).not.toBeNull();
  }, 30_000);

  it("o Desfazer descartado porque o produto voltou não reaparece ao fechar", async () => {
    const archive = hold(api.archive, archivedJacket);
    const other = hold(api.archive, cap);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await rowAction(user, cap, "Arquivar");
    await openEdit(user);
    await archive.succeed();
    await settle();
    // restored on another device: the read after the other row's refusal shows it active, newer than the archive
    api.list.mockResolvedValue({
      products: [{ ...jacket, version: 3 }, shirt, cap],
    });
    await other.refuse();
    await waitFor(() => expect(said(ARCHIVED)).toBeNull());

    await close(user, "Cancelar");

    expect(said(ARCHIVED)).toBeNull();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
    expect(said(`Arquivar “Boné”: ${GONE}`)).not.toBeNull();
  }, 30_000);
});

describe("Produtos: a recusa diz a ação e o produto", () => {
  it.each([
    ["não existe", new ORPCError("NOT_FOUND"), GONE],
    ["sem resposta", new TypeError("Failed to fetch"), CHANGE_FAULT_UNKNOWN],
  ])(
    "ao arquivar (%s)",
    async (_name, cause, message) => {
      const held = hold(api.archive, archivedJacket);
      const user = await renderPage();
      await rowAction(user, jacket, "Arquivar");

      await held.refuse(cause);

      expect(said(`Arquivar “Jaqueta”: ${message}`)).not.toBeNull();
    },
    30_000
  );

  it("ao restaurar", async () => {
    const held = hold(api.restore, oldCoat);
    const user = await renderPage();
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await screen.findByRole("button", { name: "Mais ações para Casaco" });
    await rowAction(user, oldCoat, "Restaurar");

    await held.refuse();

    expect(said(`Restaurar “Casaco”: ${GONE}`)).not.toBeNull();
  }, 30_000);

  it("no Desfazer", async () => {
    api.archive.mockResolvedValue({ changed: true, product: archivedJacket });
    api.restore.mockRejectedValue(new ORPCError("NOT_FOUND"));
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await screen.findByText(ARCHIVED);

    await user.click(button("Desfazer"));

    expect(
      await screen.findByText(`Restaurar “Jaqueta”: ${GONE}`)
    ).toBeTruthy();
  }, 30_000);

  it("com duas ações no ar, cada uma diz o seu produto", async () => {
    const first = hold(api.archive, archivedJacket);
    const second = hold(api.archive, cap);
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await rowAction(user, cap, "Arquivar");

    await second.refuse();
    expect(said(`Arquivar “Boné”: ${GONE}`)).not.toBeNull();

    await first.refuse();
    expect(said(REFUSED)).not.toBeNull();
    expect(said(`Arquivar “Boné”: ${GONE}`)).toBeNull();
  }, 30_000);
});
