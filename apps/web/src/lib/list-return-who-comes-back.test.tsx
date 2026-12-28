// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { createSessionLookup } from "./session-lookup";

// the tab's own lookup, with its memory, over an answer each test chooses
const server = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("./browser-connection", async () => {
  const { createSessionLookup: create } = await vi.importActual<{
    createSessionLookup: typeof createSessionLookup;
  }>("./session-lookup");
  return {
    browserSessionLookup: create({ fetch: server.fetch, now: () => 0 }),
  };
});

import { browserSessionLookup as lookup } from "./browser-connection";
import { useListReturn } from "./list-return";

const STORE = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER_STORE = "0199c2d0-0000-7000-8000-00000000a002";
const SEARCH = "11 90000-0002";
const CHOICE = { filter: "zero", query: SEARCH };
const LEFT = { ...CHOICE, scrollY: 0 };

const sessionOf = (id: string) =>
  Response.json({ user: { email: "a@b.c", id } });
const signedInAs = (id: string) =>
  server.fetch.mockImplementation(() => Promise.resolve(sessionOf(id)));
const answeredWith = (status: number) =>
  server.fetch.mockImplementation(() =>
    Promise.resolve(Response.json({}, { status }))
  );

type Api = ReturnType<typeof useListReturn>;
const seen: { current: Api | null } = { current: null };

function List({ store }: { store: string }) {
  seen.current = useListReturn("estoque", store);
  return null;
}

async function opened(store = STORE) {
  const view = render(<List store={store} />);
  await act(async () => undefined);
  return view;
}

/** The person leaves the list by a way it offers, with the shell having already asked who they are. */
async function leftByTheList() {
  await lookup.read();
  const view = await opened();
  act(() => seen.current?.remember(CHOICE));
  view.unmount();
}

const storedText = () => JSON.stringify({ ...window.sessionStorage });

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/lista");
  lookup.forget();
  server.fetch.mockReset();
  signedInAs("user-a");
});

afterEach(cleanup);

describe("useListReturn: a quem a lista volta", () => {
  it("outra pessoa entrou por outra aba: pergunta de novo ao servidor e não mostra a busca da anterior", async () => {
    await leftByTheList();
    signedInAs("user-b");

    await opened();

    expect(seen.current?.opening).toBeNull();
    expect(storedText()).not.toContain(SEARCH);
  });

  it("o servidor recusa com 403: nada volta e some o que as outras entradas guardaram", async () => {
    await leftByTheList();
    window.history.pushState(null, "", "/lista");
    await leftByTheList();
    answeredWith(403);

    await opened();

    expect(seen.current?.opening).toBeNull();
    expect(storedText()).not.toContain(SEARCH);
  });

  it("o servidor falha (503): vale a última pessoa conhecida e a lista volta", async () => {
    await leftByTheList();
    answeredWith(503);

    await opened();

    expect(seen.current?.opening).toEqual(LEFT);
  });

  it("voltar numa página recém-carregada, sem resposta e sem ninguém conhecido: a lista volta", async () => {
    await leftByTheList();
    lookup.forget();
    server.fetch.mockRejectedValue(new TypeError("Failed to fetch"));

    await opened();

    expect(seen.current?.opening).toEqual(LEFT);
  });
});

describe("useListReturn: quando o guardado se gasta", () => {
  it("aberta por outra loja na mesma entrada, o guardado some e não volta nem para a loja de origem", async () => {
    await leftByTheList();

    const other = await opened(OTHER_STORE);
    expect(seen.current?.opening).toBeNull();
    expect(storedText()).not.toContain(SEARCH);
    other.unmount();
    await opened();

    expect(seen.current?.opening).toBeNull();
  });

  it("sair antes de o servidor responder não gasta o guardado: a próxima abertura o recebe", async () => {
    await leftByTheList();
    const answers: (() => void)[] = [];
    server.fetch.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          answers.push(() => resolve(sessionOf("user-a")));
        })
    );
    const first = await opened();
    first.unmount();
    await opened();

    // one by one, in the order asked: the answer to the screen that left comes first
    const [left, current] = answers;
    await act(async () => left?.());
    await act(async () => current?.());

    await vi.waitFor(() => expect(seen.current?.opening).toEqual(LEFT));
  });
});
