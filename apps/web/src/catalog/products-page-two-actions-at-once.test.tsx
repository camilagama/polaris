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
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// the download of the import's code: a test holds it to answer before the window is there
const chunk = vi.hoisted(() => ({ arrives: Promise.resolve() }));

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/ui/use-lazy-dialog", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/ui/use-lazy-dialog")>();
  return {
    useLazyDialog: <Props,>(
      load: Parameters<typeof real.useLazyDialog<Props>>[0],
      onLoadFailed: () => void
    ) =>
      real.useLazyDialog<Props>(async () => {
        await chunk.arrives;
        return await load();
      }, onLoadFailed),
  };
});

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
    id: `0199c2d0-0000-7000-8000-00000000004${n}`,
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
const archivedJacket = product(1, "Jaqueta", "archived");
const archivedCap = product(3, "Boné", "archived");

interface Held {
  refuse: () => Promise<void>;
  succeed: () => Promise<void>;
}

/** Holds the next command of `mock` until the test answers it. */
function hold(mock: typeof api.archive, result: unknown): Held {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  mock.mockReturnValueOnce(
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
        resolve(result);
        return Promise.resolve();
      }),
  };
}

/** What is said of a product that left the list under its question. */
const LEFT_LIST = /Boné/;
const UNKNOWN_ID = "0199c2d0-0000-7000-8000-000000000049";

const changed = (of: ProductReadModel) => ({ changed: true, product: of });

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
const dialog = () => screen.getByRole("dialog");
const inDialog = (name: string) =>
  within(dialog()).getByRole<HTMLButtonElement>("button", { name });
const field = () =>
  within(dialog()).getByRole<HTMLInputElement>("textbox", {
    name: "Nome do produto",
  });
// `hidden`: the open dialog takes the page out of the accessibility tree
const rowOf = (of: ProductReadModel) =>
  screen.getByRole("button", { hidden: true, name: `Editar ${of.name}` });
const said = (text: string) => screen.getByRole("group", { name: text });
/** The whole row: what says "Arquivando…" is outside its button. */
const lineOf = (of: ProductReadModel) =>
  rowOf(of).closest<HTMLElement>("[data-product-id]")?.textContent ?? "";

/** Lets the effects and the timers of the dialog and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function rowAction(user: User, of: ProductReadModel, item: string) {
  await user.click(button(`Mais ações para ${of.name}`));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function showArchived(user: User) {
  await user.click(screen.getByRole("tab", { name: "Arquivados" }));
  await screen.findByRole("button", { name: "Mais ações para Boné" });
}

interface Form {
  command: typeof api.update;
  open: (user: User) => Promise<void>;
  result: unknown;
  saved: string;
  submit: string;
}

/** The two forms that send: a product that exists and a new one. */
const FORMS: [string, Form][] = [
  [
    "editar",
    {
      command: api.update,
      open: async (user) => {
        await user.click(rowOf(shirt));
        await screen.findByRole("dialog");
        await user.type(field(), " azul");
      },
      result: changed({ ...shirt, name: "Camisa azul", version: 2 }),
      saved: "Produto “Camisa azul” atualizado.",
      submit: "Salvar alterações",
    },
  ],
  [
    "criar",
    {
      command: api.create,
      open: async (user) => {
        await user.click(button("Novo produto"));
        await screen.findByRole("dialog");
        await user.type(field(), "Meia");
      },
      result: product(4, "Meia"),
      saved: "Produto “Meia” cadastrado.",
      submit: "Cadastrar produto",
    },
  ],
];

function expectStillSaving() {
  expect(inDialog("Salvando…").disabled).toBe(true);
  expect(inDialog("Cancelar").disabled).toBe(true);
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

// the first import of the dialog runs its whole module graph: before the tests, so their waits measure the screen
beforeAll(async () => {
  await import("./product-import/product-import-dialog");
}, 60_000);

const undo = () =>
  screen.queryByRole("button", { hidden: true, name: "Desfazer" });

beforeEach(() => {
  chunk.arrives = Promise.resolve();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products:
        status === "archived"
          ? [archivedJacket, archivedCap]
          : [jacket, shirt, cap],
    })
  );
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/products");
});

describe("Produtos: arquivar ainda no ar enquanto o formulário salva", {
  timeout: 30_000,
}, () => {
  describe.each(FORMS)("%s", (_name, form) => {
    it.each(["succeed", "refuse"] as const)(
      "a resposta do arquivamento (%s) não apaga o envio: segue ocupado e sem segundo pedido",
      async (answer) => {
        const archive = hold(api.archive, changed(archivedJacket));
        const send = hold(form.command, form.result);
        const user = await renderPage();
        await rowAction(user, jacket, "Arquivar");
        await form.open(user);
        await user.click(inDialog(form.submit));
        await waitFor(() => expectStillSaving());

        await archive[answer]();
        await settle();

        expectStillSaving();
        await user.click(inDialog("Salvando…"));
        await user.keyboard("{Enter}");
        await user.keyboard("{Escape}");
        expect(form.command).toHaveBeenCalledTimes(1);
        expect(dialog()).toBeTruthy();

        await send.succeed();
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getByText(form.saved)).toBeTruthy();
        // the "Desfazer" of the archive does not stay beside what was saved
        expect(undo()).toBeNull();
      }
    );

    it("o fim do salvamento não apaga o arquivamento: a linha segue ocupada", async () => {
      const archive = hold(api.archive, changed(archivedJacket));
      const send = hold(form.command, form.result);
      const user = await renderPage();
      await rowAction(user, jacket, "Arquivar");
      await form.open(user);
      await user.click(inDialog(form.submit));
      expect(lineOf(jacket)).toContain("Arquivando…");

      await send.succeed();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" });

      expect(lineOf(jacket)).toContain("Arquivando…");
      expect(button("Mais ações para Jaqueta").disabled).toBe(true);
      expect(api.archive).toHaveBeenCalledTimes(1);

      await archive.succeed();
      await waitFor(() =>
        expect(said("Produto “Jaqueta” arquivado.")).toBeTruthy()
      );
      expect(lineOf(jacket)).not.toContain("Arquivando…");
    });
  });

  it("o fim de um arquivamento não apaga o de outra linha", async () => {
    const first = hold(api.archive, changed(archivedJacket));
    hold(api.archive, changed(archivedCap));
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await rowAction(user, cap, "Arquivar");
    api.list.mockResolvedValue({ products: [shirt, cap] });

    await first.succeed();
    await screen.findByRole("button", { name: "Mais ações para Boné" });
    await settle();

    expect(lineOf(cap)).toContain("Arquivando…");
  });
});

interface Window {
  action: "archive" | "restore";
  answered: ProductReadModel;
  close: (user: User) => Promise<void>;
  open: (user: User) => Promise<void>;
  succeeded: string;
  verb: "Arquivar" | "Restaurar";
}

/** The two other windows of Produtos, each opened with the command of a row on the way. */
const WINDOWS: [string, Window][] = [
  [
    "Importar planilha",
    {
      action: "archive",
      answered: archivedJacket,
      close: (user) => user.keyboard("{Escape}"),
      open: async (user) => {
        await rowAction(user, jacket, "Arquivar");
        await user.click(button("Importar planilha"));
        await screen.findByRole("dialog", { name: "Importar planilha" });
      },
      succeeded: "Produto “Jaqueta” arquivado.",
      verb: "Arquivar",
    },
  ],
  [
    "a confirmação de excluir",
    {
      action: "restore",
      answered: jacket,
      close: (user) => user.click(inDialog("Manter arquivado")),
      open: async (user) => {
        await showArchived(user);
        await rowAction(user, archivedJacket, "Restaurar");
        await rowAction(user, archivedCap, "Excluir…");
        await screen.findByRole("dialog");
      },
      succeeded: "Produto “Jaqueta” restaurado.",
      verb: "Restaurar",
    },
  ],
];

describe.each(WINDOWS)(
  "Produtos: a resposta chega com %s aberta",
  (_name, window_) => {
    it.each(["succeed", "refuse"] as const)(
      "o foco fica na janela, e o aviso aparece na página e segue nela depois de fechar (%s)",
      async (answer) => {
        const held = hold(api[window_.action], changed(window_.answered));
        const user = await renderPage();
        await window_.open(user);
        await settle();
        const focused = document.activeElement as HTMLElement;
        expect(dialog().contains(focused)).toBe(true);

        await held[answer]();
        await settle();

        expect(document.activeElement).toBe(focused);
        const text =
          answer === "succeed"
            ? window_.succeeded
            : `${window_.verb} “Jaqueta”: ${productErrorMessage(new ORPCError("NOT_FOUND"), window_.action)}`;
        const message = screen.getByText(text);
        expect(dialog().contains(message)).toBe(false);

        await window_.close(user);
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await settle();
        expect(screen.getByText(text)).toBeTruthy();
      },
      30_000
    );
  }
);

describe("Produtos: a confirmação de excluir fecha depois da resposta", () => {
  it("com a lista ainda sendo relida, o foco vai ao título", async () => {
    const held = hold(api.restore, changed(jacket));
    const user = await renderPage();
    await showArchived(user);
    await rowAction(user, archivedJacket, "Restaurar");
    await rowAction(user, archivedCap, "Excluir…");
    await screen.findByRole("dialog");
    api.list.mockReturnValue(new Promise(() => undefined));
    await held.succeed();
    await settle();

    await user.click(inDialog("Manter arquivado"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await settle();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Produtos" })
    );
  }, 30_000);
});

/** The archive answered with "Ativos" left behind, the question of "Boné" open over "Arquivados". */
async function archiveThenAskToDeleteCap() {
  const held = hold(api.archive, changed(archivedJacket));
  const user = await renderPage();
  await rowAction(user, jacket, "Arquivar");
  await showArchived(user);
  await rowAction(user, archivedCap, "Excluir…");
  await screen.findByRole("dialog");
  return { held, user };
}

describe("Produtos: o Desfazer sai com a frase dele", () => {
  it("excluir depois da resposta não o deixa ao lado de excluído", async () => {
    api.delete.mockResolvedValue({ product: archivedCap });
    const { held, user } = await archiveThenAskToDeleteCap();
    await held.succeed();
    await settle();
    expect(undo()).not.toBeNull();

    await user.type(
      screen.getByLabelText("Digite o nome do produto para confirmar"),
      "Boné"
    );
    await user.click(inDialog("Excluir produto"));
    await screen.findByText("Produto “Boné” excluído.");

    expect(undo()).toBeNull();
  }, 30_000);

  it("o produto perguntado sair da lista também não", async () => {
    const { held } = await archiveThenAskToDeleteCap();
    api.list.mockResolvedValue({ products: [archivedJacket] });

    await held.succeed();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await settle();

    expect(screen.getByText(LEFT_LIST)).toBeTruthy();
    expect(undo()).toBeNull();
  }, 30_000);
});

describe("Produtos: sem janela na tela, a resposta leva o foco ao aviso", () => {
  const archived = "Produto “Jaqueta” arquivado.";

  async function expectNoticeFocused(text: string) {
    await waitFor(() => expect(document.activeElement).toBe(said(text)));
  }

  it("com a importação já fechada", async () => {
    const held = hold(api.archive, changed(archivedJacket));
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await user.click(button("Importar planilha"));
    await screen.findByRole("dialog", { name: "Importar planilha" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await held.succeed();

    await expectNoticeFocused(archived);
  }, 30_000);

  it("com o código da importação ainda baixando", async () => {
    chunk.arrives = new Promise(() => undefined);
    const held = hold(api.archive, changed(archivedJacket));
    const user = await renderPage();
    await rowAction(user, jacket, "Arquivar");
    await user.click(button("Importar planilha"));
    expect(screen.queryByRole("dialog")).toBeNull();

    await held.succeed();

    await expectNoticeFocused(archived);
  }, 30_000);

  it("com a confirmação de excluir já fechada", async () => {
    const held = hold(api.restore, changed(jacket));
    const user = await renderPage();
    await showArchived(user);
    await rowAction(user, archivedJacket, "Restaurar");
    await rowAction(user, archivedCap, "Excluir…");
    await screen.findByRole("dialog");
    await user.click(inDialog("Manter arquivado"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await held.succeed();

    await expectNoticeFocused("Produto “Jaqueta” restaurado.");
  }, 30_000);
});

describe("Produtos: a falha do endereço não tira o foco da confirmação", () => {
  it("a releitura da resposta não a traz de volta sobre a janela", async () => {
    window.history.replaceState(null, "", `/products?produto=${UNKNOWN_ID}`);
    let failLink: () => void = () => undefined;
    api.list.mockImplementation(({ status }: { status: string }) => {
      if (status === "all") {
        return new Promise((_resolve, reject) => {
          failLink = () => reject(new ORPCError("FORBIDDEN"));
        });
      }
      return Promise.resolve({
        products:
          status === "archived"
            ? [archivedJacket, archivedCap]
            : [jacket, shirt, cap],
      });
    });
    const held = hold(api.restore, changed(jacket));
    const user = await renderPage();
    await showArchived(user);
    await rowAction(user, archivedJacket, "Restaurar");
    await act(() => {
      failLink();
      return Promise.resolve();
    });
    await screen.findByRole("alert");
    await rowAction(user, archivedCap, "Excluir…");
    await screen.findByRole("dialog");
    await settle();
    const focused = document.activeElement;
    expect(dialog().contains(focused)).toBe(true);

    await held.succeed();
    await settle();

    expect(document.activeElement).toBe(focused);
  }, 30_000);
});
