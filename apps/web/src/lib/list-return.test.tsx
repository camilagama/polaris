// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { type MouseEvent, useCallback } from "react";
import { createPortal } from "react-dom";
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

import { forgetListReturnOnReload, useListReturn } from "./list-return";
import { clearListReturns } from "./list-return-storage";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const SEARCH = "11 90000-0002";
const CHOICE = { filter: "zero", query: SEARCH };

const signedInAs = (id: string) => ({
  body: { user: { email: "a@b.c", id } },
  status: 200,
});

type Api = ReturnType<typeof useListReturn>;
const seen: { current: Api | null } = { current: null };

function List({ list }: { list: string }) {
  const listReturn = useListReturn(list, ORG);
  seen.current = listReturn;
  const { rememberOnLink } = listReturn;
  const onClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => rememberOnLink(event, CHOICE),
    [rememberOnLink]
  );
  return (
    <div onClickCapture={onClick}>
      <a href="/outra">Outra tela</a>
      <a href="/lista?aba=2">Mesma tela</a>
      <a href="https://exemplo.invalid/fora">Fora do app</a>
      <a href="/outra" rel="noopener" target="_blank">
        Aba nova
      </a>
      <a download href="/planilha.csv">
        Baixar
      </a>
      <a aria-disabled="true" href="/outra">
        Desligado
      </a>
      <span>Sem link</span>
      {createPortal(<a href="/outra">Link do diálogo</a>, document.body)}
    </div>
  );
}

const opened = async (list = "estoque") => {
  const view = render(<List list={list} />);
  await act(async () => undefined);
  return view;
};

const storedText = () => JSON.stringify({ ...window.sessionStorage });

async function leftByTheList(list = "estoque") {
  const view = await opened(list);
  window.scrollTo(0, 300);
  act(() => seen.current?.remember(CHOICE));
  view.unmount();
  window.scrollTo(0, 0);
}

function loadedBy(type: string) {
  vi.spyOn(window.performance, "getEntriesByType").mockReturnValue([
    { type } as unknown as PerformanceEntry,
  ]);
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/lista");
  api.lastUser.current = "user-a";
  api.session.mockReset().mockResolvedValue(signedInAs("user-a"));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useListReturn", () => {
  it("devolve a escolha e a posição à mesma lista", async () => {
    await leftByTheList();
    await opened();

    expect(seen.current?.opening).toEqual({ ...CHOICE, scrollY: 300 });
  });

  it("não devolve a outra lista", async () => {
    await leftByTheList("estoque");
    await opened("produtos");

    expect(seen.current?.opening).toBeNull();
  });

  it("guarda só uma marca na entrada: o texto fica fora dela e do endereço", async () => {
    await leftByTheList();

    expect(JSON.stringify(window.history.state)).not.toContain(SEARCH);
    expect(window.location.href).not.toContain("90000");
    expect(storedText()).toContain(SEARCH);
  });

  it("recarregar a página com a marca abre limpa e apaga o que estava guardado", async () => {
    await leftByTheList();
    loadedBy("reload");

    forgetListReturnOnReload();
    await opened();

    expect(seen.current?.opening).toBeNull();
    expect(storedText()).not.toContain(SEARCH);
  });

  it("carregar pela volta do navegador mantém", async () => {
    await leftByTheList();
    loadedBy("back_forward");

    forgetListReturnOnReload();
    await opened();

    expect(seen.current?.opening).toEqual({ ...CHOICE, scrollY: 300 });
  });

  it("sessão que acaba enquanto se pergunta quem é: nada volta", async () => {
    await leftByTheList();
    let answer: (value: unknown) => void = () => undefined;
    api.session.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await opened();
    expect(seen.current?.opening).toBeUndefined();

    clearListReturns(window.sessionStorage);
    await act(async () => answer(signedInAs("user-a")));

    expect(seen.current?.opening).toBeNull();
  });

  it("sem poder perguntar quem é, não devolve a quem o servidor já nomeou como outra pessoa", async () => {
    await leftByTheList();
    api.lastUser.current = "user-b";
    api.session.mockRejectedValue(new TypeError("Failed to fetch"));

    await opened();

    expect(seen.current?.opening).toBeNull();
  });

  it("montar a lista sem nada a devolver não pergunta nada ao servidor", async () => {
    await opened();

    expect(api.session).not.toHaveBeenCalled();
  });

  it("o servidor diz que não há sessão: o que outras entradas guardaram também some", async () => {
    await leftByTheList();
    window.history.pushState(null, "", "/lista");
    await leftByTheList();
    api.session.mockResolvedValue({ body: null, status: 200 });

    await opened();

    expect(seen.current?.opening).toBeNull();
    expect(storedText()).not.toContain(SEARCH);
  });

  it.each([
    ["inteira, da memória do navegador, gasta o que foi guardado", true, false],
    ["pela primeira vez mantém o que foi guardado", false, true],
  ])("a página mostrada %s", async (_name, persisted, kept) => {
    await opened();
    act(() => seen.current?.remember(CHOICE));

    act(() => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
    });

    expect(storedText().includes(SEARCH)).toBe(kept);
    expect(JSON.stringify(window.history.state) !== "{}").toBe(kept);
  });

  it("um clique num link para outra tela do app guarda", async () => {
    const view = await opened();
    clickOn(view.getByText("Outra tela"));

    expect(storedText()).toContain(SEARCH);
  });

  it.each([
    "Mesma tela",
    "Fora do app",
    "Aba nova",
    "Baixar",
    "Desligado",
    "Sem link",
  ])("um clique em %s não guarda", async (text) => {
    const view = await opened();
    clickOn(view.getByText(text));

    expect(storedText()).not.toContain(SEARCH);
    expect(window.history.state).toBeNull();
  });
});

describe("useListReturn: saídas por diálogo", () => {
  it("o link de um diálogo, desenhado fora da lista, não guarda no clique", async () => {
    const view = await opened();
    clickOn(view.getByText("Link do diálogo"));

    expect(storedText()).not.toContain(SEARCH);
    expect(window.history.state).toBeNull();
  });

  it("guardar de novo na mesma entrada não deixa uma segunda cópia", async () => {
    await opened();
    act(() => seen.current?.remember(CHOICE));
    act(() => seen.current?.remember({ ...CHOICE, query: "Bia" }));

    expect(window.sessionStorage.length).toBe(1);
    expect(storedText()).toContain("Bia");
  });
});

/** The click goes through React and is then stopped: the environment would try to load the other page. */
function clickOn(element: HTMLElement) {
  const stop = (event: Event) => event.preventDefault();
  window.addEventListener("click", stop);
  fireEvent.click(element);
  window.removeEventListener("click", stop);
}
