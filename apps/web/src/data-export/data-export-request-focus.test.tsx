// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DataExportCalls,
  DataExportCards,
  type DataExportCardsProps,
} from "./data-export-cards";
import {
  type DataExportItem,
  REQUEST_DONE_TEXT,
  type RequestRefusal,
} from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const REQUEST_BUTTON = "Pedir cópia dos dados";
const REFRESH_BUTTON = "Atualizar lista";
const JSON_LABEL = "Arquivo completo (para técnico ou outro sistema)";
const CSV_LABEL = "Planilha (abre no Excel)";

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

function props(
  overrides: Partial<DataExportCardsProps> = {}
): DataExportCardsProps {
  return {
    calls,
    fileHref: (id, ordinal) => `/files/${id}/${ordinal}`,
    online: true,
    timeZone: "America/Sao_Paulo",
    ...overrides,
  };
}

function mount(overrides: Partial<DataExportCardsProps> = {}) {
  return render(<DataExportCards {...props(overrides)} />);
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

function checkbox(label: string): HTMLElement {
  const match = [
    ...document.querySelectorAll<HTMLLabelElement>(
      'label[for^="data-export-format-"]'
    ),
  ].find((candidate) => candidate.textContent === label);
  const control = match
    ? document.querySelector<HTMLElement>(
        `[role="checkbox"][aria-labelledby="${match.id}"]`
      )
    : null;
  if (!control) {
    throw new Error(`sem caixa "${label}"`);
  }
  return control;
}

function describedBy(element: HTMLElement): HTMLElement | null {
  const id = element.getAttribute("aria-describedby");
  return id ? document.getElementById(id) : null;
}

function preparing(): DataExportItem {
  return {
    errorCode: null,
    expiresAt: null,
    files: [],
    formats: ["json"],
    id: "exp-0",
    requestedAt: new Date(NOW.getTime() - 60_000).toISOString(),
    status: "requested",
  };
}

// happy-dom ignores blur() on a disabled control and the browser drops the focus of one that turns disabled, so the
// button is blurred in its own click, before React draws it disabled
function pressRequestWithFocusDropped() {
  const request = button(REQUEST_BUTTON);
  request.focus();
  request.addEventListener("click", () => request.blur(), { once: true });
  fireEvent.click(request);
  expect(request.hasAttribute("disabled")).toBe(true);
  expect(document.activeElement).toBe(document.body);
  return request;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  calls.list.mockReset();
  calls.listRefusal.mockClear();
  calls.request.mockReset();
  calls.requestRefusal.mockReset();
  calls.list.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DataExportCards: o foco ao fim do pedido", () => {
  it("pedido aceito: o foco volta ao botão, que fica aria-disabled e descrito pela confirmação", async () => {
    const pending = deferred<{ id: string }>();
    calls.request.mockReturnValue(pending.promise);
    mount();
    await settle();

    const request = pressRequestWithFocusDropped();

    pending.resolve({ id: "exp-9" });
    await settle();

    expect(request.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(request);
    expect(request.getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(request)?.textContent).toBe(REQUEST_DONE_TEXT);
  });

  it("pedido recusado por limite: o foco volta ao botão, que fica aria-disabled e descrito pelo motivo", async () => {
    const pending = deferred<{ id: string }>();
    const refused: RequestRefusal = {
      repeatsNow: true,
      text: "Já há uma cópia",
    };
    calls.request.mockReturnValue(pending.promise);
    calls.requestRefusal.mockReturnValue(refused);
    mount();
    await settle();

    const request = pressRequestWithFocusDropped();
    pending.reject(new Error("limite"));
    await settle();

    expect(document.activeElement).toBe(request);
    expect(request.getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(request)?.textContent).toContain(refused.text);
  });

  it("pedido não confirmado: o foco volta ao botão, que segue ligado", async () => {
    const pending = deferred<{ id: string }>();
    calls.request.mockReturnValue(pending.promise);
    calls.requestRefusal.mockReturnValue({
      repeatsNow: false,
      text: "Não confirmado",
    });
    mount();
    await settle();

    const request = pressRequestWithFocusDropped();
    pending.reject(new Error("sem resposta"));
    await settle();

    expect(document.activeElement).toBe(request);
    expect(request.hasAttribute("aria-disabled")).toBe(false);
  });

  it("com o foco em outro controle quando a resposta chega, ele fica lá", async () => {
    const pending = deferred<{ id: string }>();
    calls.request.mockReturnValue(pending.promise);
    mount();
    await settle();

    const request = button(REQUEST_BUTTON);
    request.focus();
    fireEvent.click(request);
    const refresh = button(REFRESH_BUTTON);
    refresh.focus();

    pending.resolve({ id: "exp-9" });
    await settle();

    expect(document.activeElement).toBe(refresh);
  });

  it("sem conexão, o foco não se move", async () => {
    mount({ online: false });
    await settle();

    fireEvent.click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("sem formato marcado, o foco não se move", async () => {
    mount();
    await settle();
    fireEvent.click(checkbox(JSON_LABEL));
    fireEvent.click(checkbox(CSV_LABEL));

    fireEvent.click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("com cópia já em preparo, o foco não se move", async () => {
    calls.list.mockResolvedValue([preparing()]);
    mount();
    await settle();

    fireEvent.click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});
