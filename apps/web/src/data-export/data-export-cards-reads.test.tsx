// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIST_REFRESHING_TEXT } from "@/lib/list-refresh-text";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import {
  type DataExportItem,
  NO_EXPORTS_TEXT,
  REQUEST_DONE_TEXT,
} from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const REQUEST_BUTTON = "Pedir cópia dos dados";
const REFRESH_BUTTON = "Atualizar lista";

type List = readonly DataExportItem[];

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn((error: unknown) => `lista:${String(error)}`),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

function mount() {
  return render(
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online
      timeZone="America/Sao_Paulo"
    />
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

function button(name: string): HTMLElement {
  const found = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === name
  );
  if (!found) {
    throw new Error(`sem botão "${name}"`);
  }
  return found;
}

async function press(name: string) {
  fireEvent.click(button(name));
  await settle();
}

function entries(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("li[data-export-state]")];
}

const busy = () => button(REFRESH_BUTTON).getAttribute("aria-busy");

const statusTexts = () =>
  [...document.querySelectorAll('[role="status"]')].map(
    (status) => status.textContent
  );

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  calls.list.mockReset();
  calls.listRefusal.mockClear();
  calls.request.mockReset();
  calls.requestRefusal.mockReset();
  calls.list.mockResolvedValue([]);
  calls.request.mockResolvedValue({ id: "exp-1" });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DataExportCards: Atualizar lista", () => {
  it("fica ocupado até a resposta, e o segundo toque não lê de novo", async () => {
    mount();
    await settle();
    const pending = deferred<List>();
    calls.list.mockReturnValue(pending.promise);

    await press(REFRESH_BUTTON);

    expect(busy()).toBe("true");
    expect(statusTexts()).toContain(LIST_REFRESHING_TEXT);
    await press(REFRESH_BUTTON);
    expect(calls.list).toHaveBeenCalledTimes(2);

    pending.resolve([]);
    await settle();
    expect(busy()).toBe("false");
  });

  it("a leitura que dá certo tira o erro da anterior", async () => {
    calls.list.mockRejectedValueOnce(new Error("sem rede"));
    mount();
    await settle();
    expect(document.body.textContent).toContain("lista:Error: sem rede");

    await press(REFRESH_BUTTON);

    expect(document.body.textContent).not.toContain("lista:");
    expect(document.body.textContent).toContain(NO_EXPORTS_TEXT);
  });
});

describe("DataExportCards: a resposta atrasada de uma leitura anterior ao pedido", () => {
  it("não apaga a confirmação do pedido", async () => {
    mount();
    await settle();
    const pending = deferred<List>();
    calls.list.mockReturnValue(pending.promise);
    await press(REFRESH_BUTTON);
    await press(REQUEST_BUTTON);
    expect(document.body.textContent).toContain(REQUEST_DONE_TEXT);

    pending.resolve([]);
    await settle();

    expect(document.body.textContent).toContain(REQUEST_DONE_TEXT);
    expect(entries()).toHaveLength(1);
  });

  it("não mostra erro da lista quando ela falha", async () => {
    const pending = deferred<List>();
    calls.list.mockReturnValue(pending.promise);
    mount();
    await press(REQUEST_BUTTON);

    pending.reject(new Error("sem rede"));
    await settle();

    expect(document.body.textContent).not.toContain("lista:");
    expect(entries()).toHaveLength(1);
  });

  it("não encerra a espera da leitura que ainda está em andamento", async () => {
    const first = deferred<List>();
    const second = deferred<List>();
    calls.list.mockReturnValueOnce(first.promise);
    calls.list.mockReturnValue(second.promise);
    mount();
    await press(REQUEST_BUTTON);
    await press(REFRESH_BUTTON);
    expect(calls.list).toHaveBeenCalledTimes(2);

    first.resolve([]);
    await settle();

    expect(busy()).toBe("true");
    await press(REFRESH_BUTTON);
    expect(calls.list).toHaveBeenCalledTimes(2);

    second.resolve([]);
    await settle();
    expect(busy()).toBe("false");
  });
});
