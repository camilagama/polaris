// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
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
  list: vi.fn(),
  restore: vi.fn(),
}));
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let current: null | Record<string, unknown> = null;
  return {
    get: () => current,
    set: (next: null | Record<string, unknown>) => {
      current = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      archive: (input: unknown) => api.archive(input),
      list: (input: unknown) => api.list(input),
      restore: (input: unknown) => api.restore(input),
    },
  },
}));
vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useLocalWorkspace: () =>
      useSyncExternalStore(device.subscribe, device.get, device.get),
  };
});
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

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { productErrorMessage } from "./product-errors";
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Jaqueta");
const boot = product(2, "Bota");

const JACKET_ARCHIVED = "Produto “Jaqueta” arquivado.";
const JACKET_RESTORED = "Produto “Jaqueta” restaurado.";
const BOOT_ARCHIVED = "Produto “Bota” arquivado.";
const EDIT_JACKET = "Editar Jaqueta";
const NOT_CONFIRMED = `Restaurar “Jaqueta”: ${productErrorMessage(
  new TypeError("Failed to fetch"),
  "restore"
)}`;

let rows: ProductReadModel[] = [];

function moved(id: string, status: ProductReadModel["status"]) {
  const before = rows.find((row) => row.id === id);
  if (!before) {
    throw new Error("unknown product");
  }
  const after: ProductReadModel = {
    ...before,
    archivedAt: status === "archived" ? "2026-11-01T12:00:00.000Z" : null,
    status,
    version: before.version + 1,
  };
  rows = rows.map((row) => (row.id === id ? after : row));
  return { changed: true, product: after };
}

const serverList = ({ status }: { status: string }) =>
  Promise.resolve({ products: rows.filter((row) => row.status === status) });

const lostAnswer = () => new TypeError("Failed to fetch");

function restoreSavedAnswerLost() {
  api.restore.mockImplementationOnce(({ id }: { id: string }) => {
    moved(id, "active");
    return Promise.reject(lostAnswer());
  });
}

function restoreNeverArrives() {
  api.restore.mockImplementationOnce(() => Promise.reject(lostAnswer()));
}

const syncNow = vi.fn<() => Promise<void>>();
let local: ReturnType<typeof toLocalProductRow>[] = [];

function pull(): Promise<void> {
  local = rows.map(toLocalProductRow);
  device.set({ ...device.get() });
  return Promise.resolve();
}

function deviceCopy() {
  local = rows.map(toLocalProductRow);
  device.set({
    dataVersion: 0,
    online: true,
    runtime: {
      localDataChanged: () => device.set({ ...device.get() }),
      refreshCounts: () => Promise.resolve(),
      syncNow: () => syncNow(),
    },
    stores: {
      outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
      writer: {
        rows: (collection: string) =>
          Promise.resolve(collection === "products" ? local : []),
        upsert: (_collection: string, added: typeof local) => {
          local = [
            ...local.filter((row) => !added.some((next) => next.id === row.id)),
            ...added,
          ];
          return Promise.resolve();
        },
      },
    },
  });
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  device.set(null);
  rows = [jacket, boot];
  for (const mock of [...Object.values(api), syncNow]) {
    mock.mockReset();
  }
  api.list.mockImplementation(serverList);
  api.archive.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, "archived"))
  );
  api.restore.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(moved(id, "active"))
  );
  syncNow.mockImplementation(pull);
});

afterEach(cleanup);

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

async function archive(user: User, name = "Jaqueta") {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
  await screen.findByText(`Produto “${name}” arquivado.`);
}

const undoButton = () => screen.queryByRole("button", { name: "Desfazer" });

const theUndo = () => screen.getByRole("button", { name: "Desfazer" });

const undoIsOn = () =>
  waitFor(() => expect(theUndo().getAttribute("aria-disabled")).toBeNull());

const theError = () => screen.findByText(NOT_CONFIRMED);

function holdTheReread(usesCopy: boolean) {
  let release = (): void => undefined;
  const held = <T,>(answer: () => Promise<T>) =>
    new Promise<T>((resolve) => {
      release = () => resolve(answer());
    });
  if (usesCopy) {
    syncNow.mockImplementationOnce(() => held(pull));
  } else {
    api.restore.mock.calls.length = 0;
    const answerList = api.list.getMockImplementation();
    api.list.mockImplementation((input: { status: string }) => {
      if (api.restore.mock.calls.length === 0 || !answerList) {
        return serverList(input);
      }
      api.list.mockImplementation(serverList);
      return held(() => serverList(input));
    });
  }
  return () => act(async () => release());
}

const COPIES = [
  ["sem cópia no aparelho", false],
  ["com a cópia do aparelho", true],
] as const;

for (const [where, usesCopy] of COPIES) {
  describe(`Produtos: resposta perdida do Desfazer, ${where}`, {
    timeout: 30_000,
  }, () => {
    beforeEach(() => {
      if (usesCopy) {
        deviceCopy();
      }
    });

    const rereadAsked = () =>
      waitFor(() =>
        expect(
          usesCopy ? syncNow.mock.calls.length : api.list.mock.calls.length
        ).toBeGreaterThan(usesCopy ? 0 : 2)
      );

    it("gravou: a releitura traz o produto ativo, saem o aviso e o botão, o erro fica com o foco", async () => {
      restoreSavedAnswerLost();
      const user = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect(
        await screen.findByRole("button", { name: EDIT_JACKET })
      ).toBeTruthy();
      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByText(JACKET_ARCHIVED)).toBeNull();
      expect(await theError()).toBeTruthy();
      const message = screen.getByRole("group", {
        name: NOT_CONFIRMED,
      });
      await waitFor(() => expect(document.activeElement).toBe(message));
    });

    it("o foco que estava no Desfazer vai para a mensagem quando o botão sai", async () => {
      restoreSavedAnswerLost();
      const user = renderPage();
      await archive(user);
      const release = holdTheReread(usesCopy);
      await user.click(theUndo());
      await theError();
      await undoIsOn();
      theUndo().focus();
      expect(document.activeElement).toBe(theUndo());

      await release();

      await waitFor(() => expect(undoButton()).toBeNull());
      const message = screen.getByRole("group", {
        name: NOT_CONFIRMED,
      });
      await waitFor(() => expect(document.activeElement).toBe(message));
    });

    it("não gravou: o produto segue arquivado, aviso e botão ficam e a nova tentativa restaura", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);

      await user.click(theUndo());

      expect(await theError()).toBeTruthy();
      await rereadAsked();
      await screen.findByRole("button", { name: "Editar Bota" });
      expect(screen.getByText(JACKET_ARCHIVED)).toBeTruthy();
      await undoIsOn();

      await user.click(theUndo());

      expect(await screen.findByText(JACKET_RESTORED)).toBeTruthy();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });

    it("a releitura falha: aviso e botão ficam e a nova tentativa restaura", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);
      await screen.findByRole("button", { name: "Editar Bota" });
      syncNow.mockImplementation(() => Promise.reject(lostAnswer()));
      api.list.mockImplementation(() => Promise.reject(lostAnswer()));

      await user.click(theUndo());

      expect(await theError()).toBeTruthy();
      await rereadAsked();
      expect(screen.getByText(JACKET_ARCHIVED)).toBeTruthy();
      await undoIsOn();
      syncNow.mockImplementation(pull);
      api.list.mockImplementation(serverList);

      await user.click(theUndo());

      expect(await screen.findByText(JACKET_RESTORED)).toBeTruthy();
      expect(api.restore).toHaveBeenCalledTimes(2);
    });

    const restoredLate = () => {
      moved(jacket.id, "active");
      syncNow.mockImplementation(pull);
      api.archive.mockImplementationOnce(({ id }: { id: string }) => {
        const answer = moved(id, "archived");
        local = rows.map(toLocalProductRow);
        return Promise.resolve(answer);
      });
    };

    it("a releitura que outra ação pede e mostra o produto ativo não apaga o aviso dessa ação", async () => {
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);
      await user.click(theUndo());
      await theError();
      await rereadAsked();
      restoredLate();

      await archive(user, "Bota");

      expect(
        await screen.findByRole("button", { name: EDIT_JACKET })
      ).toBeTruthy();
      expect(screen.getByText(BOOT_ARCHIVED)).toBeTruthy();
      expect(theUndo()).toBeTruthy();
    });

    it("o produto de outra ação lido ativo não tira o aviso deste, que também falhou", async () => {
      restoreNeverArrives();
      restoreNeverArrives();
      const user = renderPage();
      await archive(user);
      await user.click(theUndo());
      await theError();
      await rereadAsked();
      restoredLate();
      await archive(user, "Bota");

      await user.click(theUndo());

      await screen.findByText(NOT_CONFIRMED.replace("Jaqueta", "Bota"));
      expect(
        await screen.findByRole("button", { name: EDIT_JACKET })
      ).toBeTruthy();
      await undoIsOn();
      expect(screen.getByText(BOOT_ARCHIVED)).toBeTruthy();
    });

    it("a busca que esconde o produto não esconde a prova de que ele está ativo", async () => {
      restoreSavedAnswerLost();
      const user = renderPage();
      await archive(user);
      await user.type(screen.getByRole("searchbox"), "Bota");

      await user.click(theUndo());

      await theError();
      await waitFor(() => expect(undoButton()).toBeNull());
      expect(screen.queryByRole("button", { name: EDIT_JACKET })).toBeNull();
    });
  });
}

describe("Produtos: lista antiga na tela depois do arquivar", {
  timeout: 30_000,
}, () => {
  it("o produto ainda ativo da leitura anterior não conta como prova: aviso e botão ficam", async () => {
    restoreNeverArrives();
    const user = renderPage();
    await screen.findByRole("button", { name: EDIT_JACKET });
    api.list.mockImplementation(() => new Promise(() => undefined));
    await archive(user);
    api.list.mockImplementation(() => Promise.reject(lostAnswer()));

    await user.click(theUndo());

    expect(await theError()).toBeTruthy();
    await undoIsOn();
    expect(screen.getByText(JACKET_ARCHIVED)).toBeTruthy();
  });
});

describe("Produtos: com a cópia do aparelho, a releitura atrasada e a sincronização em voo", {
  timeout: 30_000,
}, () => {
  beforeEach(deviceCopy);

  it("o aviso de outra ação feita antes de a releitura chegar permanece", async () => {
    restoreSavedAnswerLost();
    const release = holdTheReread(true);
    api.archive.mockImplementation(({ id }: { id: string }) => {
      const answer = moved(id, "archived");
      return Promise.resolve(answer);
    });
    const user = renderPage();
    await archive(user);
    await user.click(theUndo());
    await theError();
    await archive(user, "Bota");
    expect(screen.queryByRole("button", { name: EDIT_JACKET })).toBeNull();

    await release();

    expect(
      await screen.findByRole("button", { name: EDIT_JACKET })
    ).toBeTruthy();
    expect(screen.getByText(BOOT_ARCHIVED)).toBeTruthy();
    expect(theUndo()).toBeTruthy();
  });

  it("a sincronização que chega antes da resposta não tira o botão", async () => {
    let answer = (): void => undefined;
    api.restore.mockImplementationOnce(({ id }: { id: string }) => {
      const restored = moved(id, "active");
      return new Promise((resolve) => {
        answer = () => resolve(restored);
      });
    });
    const user = renderPage();
    await archive(user);
    await user.click(theUndo());

    await act(async () => {
      await pull();
    });

    expect(
      await screen.findByRole("button", { name: EDIT_JACKET })
    ).toBeTruthy();
    expect(screen.getByText(JACKET_ARCHIVED)).toBeTruthy();
    expect(theUndo()).toBeTruthy();
    await act(async () => answer());
    expect(await screen.findByText(JACKET_RESTORED)).toBeTruthy();
  });
});
