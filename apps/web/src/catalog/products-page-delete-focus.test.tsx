// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const categoryList = vi.fn();
const deleteCall = vi.fn();
const productList = vi.fn();
/** The copy of the device: none, unless a test puts one. */
const device = vi.hoisted(() => ({ useCopy: (): unknown => null }));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.useCopy(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => categoryList() },
    product: {
      delete: (input: unknown) => deleteCall(input),
      getVariants: () => Promise.resolve({ variants: [] }),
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
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";
import { useProductDelete } from "./use-product-delete";

const organizationId = "org_1";

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name,
  organizationId,
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Jaqueta");
const cap = product(2, "Boné");

let archived: ProductReadModel[] = [];

const menuOf = (name: string) =>
  screen.queryByRole("button", { name: `Mais ações para ${name}` });
const tab = (name: string) => screen.getByRole("tab", { name });

/** The next read of the list stays in the air until the test ends it: an answer given at once never draws the skeleton. */
function holdNextRead() {
  let end: { fail: () => void; succeed: () => void } = {
    fail: () => undefined,
    succeed: () => undefined,
  };
  productList.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        end = {
          fail: () =>
            reject(
              Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" })
            ),
          succeed: () => resolve({ products: archived }),
        };
      })
  );
  return {
    fail: () => act(async () => end.fail()),
    succeed: () => act(async () => end.succeed()),
  };
}

/** The question "Excluir…" about "Jaqueta", open over "Arquivados". */
async function askToDeleteJacket() {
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
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Excluir…" }));
  await screen.findByRole("dialog");
  return user;
}

async function sendDeletion(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText("Digite o nome do produto para confirmar"),
    "Jaqueta"
  );
  await user.click(screen.getByRole("button", { name: "Excluir produto" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

/** Deletes "Jaqueta" and leaves the page reading the list again, the focus already on its tab. */
async function deleteJacket() {
  const user = await askToDeleteJacket();
  const read = holdNextRead();
  await sendDeletion(user);
  await waitFor(() => expect(document.activeElement).toBe(tab("Arquivados")));
  return { read, user };
}

/** A copy of the device with these products: the deletion writes there, and the list reads it again. */
function keepOnDevice(products: ProductReadModel[]) {
  const table = new Map(
    products.map((item) => [item.id, toLocalProductRow(item)])
  );
  const stores = {
    outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
    writer: {
      rows: (name: string) =>
        Promise.resolve(name === "products" ? [...table.values()] : []),
      upsert: (_name: string, rows: ReturnType<typeof toLocalProductRow>[]) => {
        for (const row of rows) {
          table.set(row.id, row);
        }
        return Promise.resolve();
      },
    },
  };
  const listeners = new Set<() => void>();
  const copyAt = (dataVersion: number) => ({
    dataVersion,
    online: true,
    runtime,
    stores,
  });
  const runtime = {
    localDataChanged: () => {
      copy = copyAt(copy.dataVersion + 1);
      for (const listener of listeners) {
        listener();
      }
    },
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  };
  let copy = copyAt(0);
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  // one copy for every part of the page that asks for it
  device.useCopy = () => useSyncExternalStore(subscribe, () => copy);
}

/** The neighbour was restored on another device: from now on the list of the server has it on "Ativos". */
function listNeighbourAsActive() {
  productList.mockImplementation(() =>
    Promise.resolve({ products: [{ ...cap, status: "active" }] })
  );
}

/** Lets a focus change that was still pending happen before the test looks at it. */
const settle = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  device.useCopy = () => null;
  archived = [jacket, cap];
  categoryList.mockResolvedValue({ categories: [] });
  deleteCall.mockImplementation(() => {
    archived = archived.filter((item) => item.id !== jacket.id);
    return Promise.resolve({
      product: {
        ...jacket,
        deletedAt: "2026-10-15T12:00:00.000Z",
        status: "deleted",
        version: 2,
      },
    });
  });
  productList.mockImplementation((input: { status?: string }) =>
    Promise.resolve({
      products: input.status === "archived" ? archived : [],
    })
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("o foco depois de excluir um produto sem a cópia do aparelho", {
  timeout: 30_000,
}, () => {
  it("espera na aba enquanto a lista relê e vai para o menu do vizinho quando ela volta", async () => {
    const { read } = await deleteJacket();
    expect(menuOf("Boné")).toBeNull();

    await read.succeed();

    await waitFor(() => expect(document.activeElement).toBe(menuOf("Boné")));
  });

  it("não tira a pessoa do lugar para onde ela levou o foco", async () => {
    const { read, user } = await deleteJacket();
    const search = screen.getByRole("searchbox");
    await user.click(search);

    await read.succeed();
    await settle();

    expect(menuOf("Boné")).toBeTruthy();
    expect(document.activeElement).toBe(search);
  });

  it("não move o foco de quem saiu da aba e voltou a ela", async () => {
    const { read, user } = await deleteJacket();
    await user.click(screen.getByRole("searchbox"));
    act(() => tab("Arquivados").focus());

    await read.succeed();
    await settle();

    expect(menuOf("Boné")).toBeTruthy();
    expect(document.activeElement).toBe(tab("Arquivados"));
  });

  it("não move o foco de quem soltou a aba tocando fora de qualquer controle", async () => {
    const { read } = await deleteJacket();
    act(() => tab("Arquivados").blur());

    await read.succeed();
    await settle();

    expect(menuOf("Boné")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("continua esperando quando só a janela perdeu o foco", async () => {
    const { read } = await deleteJacket();
    // the browser blurs the focused control when the window loses the focus, and it stays the active element
    act(() => {
      tab("Arquivados").dispatchEvent(new FocusEvent("blur"));
    });

    await read.succeed();

    await waitFor(() => expect(document.activeElement).toBe(menuOf("Boné")));
  });

  it("não move o foco de quem mudou de aba", async () => {
    const { read, user } = await deleteJacket();
    listNeighbourAsActive();
    await user.click(tab("Ativos"));
    await waitFor(() => expect(menuOf("Boné")).toBeTruthy());

    await read.succeed();
    await settle();

    expect(document.activeElement).toBe(tab("Ativos"));
  });

  it("não move o foco quando a aba mudou sem levar o foco", async () => {
    const { read } = await deleteJacket();
    listNeighbourAsActive();
    // some browsers do not focus a button that was tapped
    act(() => tab("Ativos").click());

    await read.succeed();
    await settle();

    expect(tab("Ativos").getAttribute("aria-selected")).toBe("true");
    expect(menuOf("Boné")).toBeTruthy();
    expect(document.activeElement).toBe(tab("Arquivados"));
  });

  it("não move o foco de quem abriu outro diálogo", async () => {
    const { read, user } = await deleteJacket();
    listNeighbourAsActive();
    // "Arquivados" has no button that opens a dialog: the way there is through "Ativos"
    await user.click(tab("Ativos"));
    await user.click(screen.getByRole("button", { name: "Novo produto" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    );

    await read.succeed();
    await settle();

    // the list is behind the dialog, out of the accessibility tree
    expect(
      document.querySelector('[aria-label="Mais ações para Boné"]')
    ).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("deixa o foco na aba quando o vizinho não está na lista nova", async () => {
    const { read } = await deleteJacket();
    archived = [product(3, "Cinto")];

    await read.succeed();
    await settle();

    expect(menuOf("Cinto")).toBeTruthy();
    expect(document.activeElement).toBe(tab("Arquivados"));
  });

  it("deixa o foco na aba quando não há vizinho", async () => {
    archived = [jacket];
    const { read } = await deleteJacket();

    await read.succeed();
    await settle();

    expect(document.activeElement).toBe(tab("Arquivados"));
  });

  it("deixa o foco na aba quando a releitura falha, e não o move na tentativa seguinte", async () => {
    const { read } = await deleteJacket();

    await read.fail();
    await settle();

    const retry = screen.getByRole("button", { name: "Tentar novamente" });
    expect(document.activeElement).toBe(tab("Arquivados"));

    // a tap that does not focus the button leaves the focus on the tab
    act(() => retry.click());

    await waitFor(() => expect(menuOf("Boné")).toBeTruthy());
    await settle();
    expect(document.activeElement).toBe(tab("Arquivados"));
  });

  it("devolve o foco ao menu do próprio produto ao cancelar", async () => {
    const user = await askToDeleteJacket();

    await user.click(screen.getByRole("button", { name: "Manter arquivado" }));
    await settle();

    expect(document.activeElement).toBe(menuOf("Jaqueta"));
  });

  it("leva o foco ao aviso quando o produto sai da lista sozinho", async () => {
    deleteCall.mockImplementation(() => {
      archived = [cap];
      return Promise.reject(
        Object.assign(new Error("CONFLICT"), {
          code: "CONFLICT",
          data: { reason: "product_version_conflict" },
        })
      );
    });
    const user = await askToDeleteJacket();

    await sendDeletion(user);
    const notice = await screen.findByText(
      "“Jaqueta” mudou em outro aparelho e saiu desta lista."
    );

    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
  });

  it("com a cópia do aparelho, vai direto para o menu do vizinho", async () => {
    keepOnDevice([jacket, cap]);
    const user = await askToDeleteJacket();

    await sendDeletion(user);

    // the local rows are read after the focus moved: the list is never a skeleton in between
    await waitFor(() => expect(menuOf("Jaqueta")).toBeNull());
    expect(document.activeElement).toBe(menuOf("Boné"));
    expect(productList).not.toHaveBeenCalled();
  });
});

/** The hook alone, for the orders of events the page cannot be made to follow. */
describe("o foco depois de excluir: a ordem entre o fechamento e a releitura", () => {
  const menu = () => menuOf("Boné") as HTMLElement;
  const statusTab = () => tab("Arquivados");

  function drawPage() {
    document.body.innerHTML = `<input aria-label="Busca"><div aria-label="Estado dos produtos"><button aria-selected="true" role="tab" type="button">Arquivados</button></div><div data-product-id="${cap.id}"><button aria-label="Mais ações para Boné" type="button">Mais</button></div>`;
  }

  async function deleteWith(
    refresh: () => Promise<boolean>,
    workspace: Parameters<typeof useProductDelete>[0]["workspace"] = null
  ) {
    drawPage();
    const hook = renderHook(
      (props: { isLoading: boolean }) =>
        useProductDelete({
          isLoading: props.isLoading,
          onDeleted: () => undefined,
          onStart: () => undefined,
          organizationId,
          products: [jacket, cap],
          refresh,
          workspace,
        }),
      { initialProps: { isLoading: false } }
    );
    act(() => hook.result.current.ask(jacket, [jacket, cap]));
    await act(() => hook.result.current.confirm());
    return hook;
  }

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("se a releitura termina antes, o fechamento já leva ao menu do vizinho", async () => {
    const hook = await deleteWith(() => Promise.resolve(true));

    expect(hook.result.current.finalFocus()).toBe(menu());
  });

  it("não move o foco que não chegou à aba", async () => {
    let end: (read: boolean) => void = () => undefined;
    const hook = await deleteWith(
      () =>
        new Promise((resolve) => {
          end = resolve;
        })
    );
    expect(hook.result.current.finalFocus()).toBe(statusTab());
    const search = screen.getByRole("textbox", { name: "Busca" });
    act(() => search.focus());

    await act(async () => end(true));

    expect(document.activeElement).toBe(search);
  });

  it("espera a lista ser desenhada quando a releitura responde com ela ainda carregando", async () => {
    let end: (read: boolean) => void = () => undefined;
    const hook = await deleteWith(
      () =>
        new Promise((resolve) => {
          end = resolve;
        })
    );
    act(() => (hook.result.current.finalFocus() as HTMLElement).focus());
    hook.rerender({ isLoading: true });
    const row = menu().parentElement as HTMLElement;
    row.remove();

    await act(async () => end(false));
    document.body.append(row);
    hook.rerender({ isLoading: false });

    expect(document.activeElement).toBe(menu());
  });

  it("com a cópia do aparelho, o fechamento não espera resposta nenhuma", async () => {
    const workspace = {
      stores: { writer: { upsert: () => Promise.resolve() } },
    } as unknown as Parameters<typeof useProductDelete>[0]["workspace"];
    const hook = await deleteWith(
      () => new Promise(() => undefined),
      workspace
    );

    expect(hook.result.current.finalFocus()).toBe(menu());
  });
});
