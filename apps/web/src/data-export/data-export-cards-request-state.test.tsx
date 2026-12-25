// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatInstant } from "../lib/format";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import { ALREADY_RUNNING_TEXT, type DataExportItem } from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const TIME_ZONE = "America/Sao_Paulo";
const REQUEST_BUTTON = "Pedir cópia dos dados";
const JSON_LABEL = "Arquivo completo (para técnico ou outro sistema)";
const IMAGES_LABEL = "Fotos dos produtos";

type List = readonly DataExportItem[];

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function item(
  id: string,
  status: DataExportItem["status"],
  overrides: Partial<DataExportItem> = {}
): DataExportItem {
  return {
    errorCode: null,
    expiresAt: null,
    files: [],
    formats: ["json"],
    id,
    requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
    status,
    ...overrides,
  };
}

function ready(id: string): DataExportItem {
  return item(id, "ready", {
    expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
    files: [{ name: "dados.json", ordinal: 1, sizeBytes: 2048 }],
  });
}

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn((error: unknown) => `lista:${String(error)}`),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

function cards(online: boolean) {
  return (
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online={online}
      timeZone={TIME_ZONE}
    />
  );
}

function mount() {
  const view = render(cards(true));
  return { goOffline: () => view.rerender(cards(false)) };
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

function requestButton(): HTMLElement {
  const found = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === REQUEST_BUTTON
  );
  if (!found) {
    throw new Error(`sem botão "${REQUEST_BUTTON}"`);
  }
  return found;
}

async function ask() {
  fireEvent.click(requestButton());
  await settle();
}

function toggle(label: string) {
  const match = [...document.querySelectorAll("label")].find(
    (candidate) => candidate.textContent === label
  );
  if (!match) {
    throw new Error(`sem caixa "${label}"`);
  }
  fireEvent.click(match);
}

function entries(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("li[data-export-state]")];
}

function titles(): (string | null)[] {
  return [...document.querySelectorAll("h3")].map(
    (heading) => heading.textContent
  );
}

function occurrences(text: string): number {
  return (document.body.textContent ?? "").split(text).length - 1;
}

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

describe("DataExportCards: a cópia recém-pedida na lista", () => {
  it("diz os formatos que a pessoa marcou", async () => {
    mount();
    await settle();
    toggle(IMAGES_LABEL);
    toggle(JSON_LABEL);

    await ask();

    expect(entries()[0]?.textContent).toContain("planilha e fotos");
    expect(entries()[0]?.textContent).not.toContain("arquivo completo");
  });

  it("diz o instante do pedido", async () => {
    mount();
    await settle();

    await ask();

    expect(entries()[0]?.textContent).toContain(
      `Pedida em ${formatInstant(NOW.toISOString(), TIME_ZONE)}`
    );
  });

  it("aparece uma vez só quando a lista já a trouxe antes da resposta do pedido", async () => {
    const list = deferred<List>();
    const request = deferred<{ id: string }>();
    calls.list.mockReturnValue(list.promise);
    calls.request.mockReturnValue(request.promise);
    mount();
    await ask();
    list.resolve([
      item("exp-1", "requested", {
        formats: ["json", "csv"],
        requestedAt: NOW.toISOString(),
      }),
    ]);
    await settle();
    expect(entries()).toHaveLength(1);

    request.resolve({ id: "exp-1" });
    await settle();

    expect(entries()).toHaveLength(1);
  });
});

describe("DataExportCards: o motivo do botão desligado", () => {
  it("a recusa de cópia em andamento não ganha uma segunda frase quando a lista a mostra", async () => {
    const list = deferred<List>();
    calls.list.mockReturnValue(list.promise);
    calls.request.mockRejectedValue(new Error("já há"));
    calls.requestRefusal.mockReturnValue({
      repeatsNow: true,
      text: ALREADY_RUNNING_TEXT,
    });
    mount();
    await ask();

    list.resolve([item("exp-0", "running")]);
    await settle();

    expect(entries()).toHaveLength(1);
    expect(occurrences(ALREADY_RUNNING_TEXT)).toBe(1);
  });

  it("a conexão que cai com uma cópia em preparo passa o motivo do botão para o aviso de conexão", async () => {
    calls.list.mockResolvedValue([item("exp-0", "requested")]);
    const screen = mount();
    await settle();

    screen.goOffline();

    expect(requestButton().getAttribute("aria-describedby")).toBe(
      "connection-required-text"
    );
  });

  it("o alerta do pedido anterior sai enquanto o novo pedido está no ar", async () => {
    calls.request.mockRejectedValueOnce(new Error("sem resposta"));
    calls.requestRefusal.mockReturnValue({
      repeatsNow: false,
      text: "Não confirmado",
    });
    mount();
    await settle();
    await ask();
    expect(occurrences("Não confirmado")).toBe(1);
    const pending = deferred<{ id: string }>();
    calls.request.mockReturnValue(pending.promise);

    await ask();

    expect(calls.request).toHaveBeenCalledTimes(2);
    expect(occurrences("Não confirmado")).toBe(0);
    pending.resolve({ id: "exp-1" });
    await settle();
  });
});

describe("DataExportCards: só a cópia em preparo trava o pedido", () => {
  it.each([
    ["pronta", ready("exp-0")],
    ["que falhou", item("exp-0", "failed")],
  ])("com uma cópia %s na lista, pede outra", async (_name, copy) => {
    calls.list.mockResolvedValue([copy]);
    mount();
    await settle();

    expect(requestButton().getAttribute("aria-disabled")).toBeNull();
    await ask();

    expect(calls.request).toHaveBeenCalledTimes(1);
  });
});

describe("DataExportCards: qual cartão vem primeiro", () => {
  it.each([
    ["nenhuma cópia", []],
    ["uma cópia em preparo", [item("exp-0", "requested")]],
    ["uma cópia que falhou", [item("exp-0", "failed")]],
  ])("com %s, Pedir cópia", async (_name, copies) => {
    calls.list.mockResolvedValue(copies);
    mount();
    await settle();

    expect(entries()).toHaveLength(copies.length);
    expect(titles()).toEqual(["Pedir cópia", "Suas cópias"]);
  });

  it("com uma cópia pronta entre outras, Suas cópias", async () => {
    calls.list.mockResolvedValue([item("exp-0", "expired"), ready("exp-1")]);
    mount();
    await settle();

    expect(titles()).toEqual(["Suas cópias", "Pedir cópia"]);
  });
});
