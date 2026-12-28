// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  lastUser: { current: undefined as string | undefined },
  session: vi.fn(),
}));

vi.mock("./browser-connection", () => ({
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => api.lastUser.current,
    read: api.session,
  },
}));

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const CHOICE = { filter: "zero", query: "11 90000-0002" };
const LEFT = { ...CHOICE, scrollY: 0 };
const KEPT_PREFIX = "polaris.lists.return.v1:";

type ListReturn = typeof import("./list-return");
let useListReturn: ListReturn["useListReturn"];

const seen: { current: ReturnType<ListReturn["useListReturn"]> | null } = {
  current: null,
};

function List() {
  seen.current = useListReturn("estoque", ORG);
  return null;
}

async function opened() {
  const view = render(<List />);
  await act(async () => undefined);
  return view;
}

async function leftByTheList() {
  const view = await opened();
  act(() => seen.current?.remember(CHOICE));
  view.unmount();
}

function keptKey(): string {
  const key = Object.keys({ ...window.sessionStorage }).find((name) =>
    name.startsWith(KEPT_PREFIX)
  );
  if (key === undefined) {
    throw new Error("nothing was kept");
  }
  return key;
}

function storageRefusing(operation: "removeItem" | "setItem") {
  const real = window.sessionStorage;
  const refuse = () => {
    throw new DOMException("refused", "QuotaExceededError");
  };
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => real.getItem(key),
    key: (index: number) => real.key(index),
    get length() {
      return real.length;
    },
    removeItem: (key: string) => real.removeItem(key),
    setItem: (key: string, value: string) => real.setItem(key, value),
    [operation]: refuse,
  });
}

// whether a session ended is remembered by the module: each case starts from a page that just loaded
beforeEach(async () => {
  vi.resetModules();
  ({ useListReturn } = await import("./list-return"));
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/lista");
  api.lastUser.current = "user-a";
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a lista guardada na aba", () => {
  it("estragada: a lista abre limpa, sem derrubar a tela", async () => {
    await leftByTheList();
    window.sessionStorage.setItem(keptKey(), "{");

    await opened();

    expect(seen.current?.opening).toBeNull();
  });

  it.each(["filter", "query", "scrollY"])(
    "sem %s: a lista abre limpa, não pela metade",
    async (field) => {
      await leftByTheList();
      const kept = JSON.parse(window.sessionStorage.getItem(keptKey()) ?? "");
      delete kept[field];
      window.sessionStorage.setItem(keptKey(), JSON.stringify(kept));

      await opened();

      expect(seen.current?.opening).toBeNull();
    }
  );

  it("sem conexão desde que a página abriu, sem ninguém nomeado: guarda e devolve", async () => {
    api.lastUser.current = undefined;
    api.session.mockRejectedValue(new TypeError("Failed to fetch"));
    await leftByTheList();

    await opened();

    expect(seen.current?.opening).toEqual(LEFT);
  });

  it("armazenamento cheio: a entrada do histórico não fica marcada como guardada", async () => {
    storageRefusing("setItem");

    await leftByTheList();

    expect(window.history.state).toBeNull();
  });

  it("o navegador recusa apagar: a lista volta assim mesmo", async () => {
    await leftByTheList();
    storageRefusing("removeItem");

    await opened();

    expect(seen.current?.opening).toEqual(LEFT);
  });

  it("sessão encerrada e o navegador recusa apagar: a lista abre limpa, sem ficar esperando", async () => {
    await leftByTheList();
    storageRefusing("removeItem");
    api.session.mockResolvedValue({ body: null, status: 200 });

    await opened();

    expect(seen.current?.opening).toBeNull();
  });

  it("sessão encerrada apaga a busca guardada e não o carrinho da venda", async () => {
    const { SALE_DRAFT_KEY_PREFIX } = await import(
      "../sales/sale-draft-storage"
    );
    const cart = `${SALE_DRAFT_KEY_PREFIX}${ORG}`;
    window.sessionStorage.setItem(cart, "{}");
    await leftByTheList();
    // a second entry of the history: coming back to it spends only its own, so this one is left to the clearing
    window.history.pushState(null, "", "/lista");
    await leftByTheList();
    api.session.mockResolvedValue({ body: null, status: 200 });

    await opened();

    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(
      CHOICE.query
    );
    expect(window.sessionStorage.getItem(cart)).toBe("{}");
  });
});
