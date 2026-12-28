// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DataExportCalls,
  DataExportCards,
  type DataExportCardsProps,
} from "./data-export-cards";
import {
  ALREADY_RUNNING_TEXT,
  type DataExportItem,
  NO_EXPORTS_TEXT,
  NO_FORMAT_TEXT,
  REQUEST_DONE_TEXT,
  type RequestRefusal,
} from "./data-export-model";

const NOW = new Date("2026-11-20T15:00:00.000Z");
const REQUEST_BUTTON = "Pedir cópia dos dados";
const REFRESH_BUTTON = "Atualizar lista";
const JSON_LABEL = "Arquivo completo (para técnico ou outro sistema)";
const CSV_LABEL = "Planilha (abre no Excel)";
const IMAGES_LABEL = "Fotos dos produtos";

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

const calls = {
  list: vi.fn<DataExportCalls["list"]>(),
  listRefusal: vi.fn((error: unknown) => `lista:${String(error)}`),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

function props(
  overrides: Partial<DataExportCardsProps> = {}
): DataExportCardsProps {
  return {
    calls,
    fileHref,
    online: true,
    timeZone: "America/Sao_Paulo",
    ...overrides,
  };
}

function mount(overrides: Partial<DataExportCardsProps> = {}) {
  const view = render(<DataExportCards {...props(overrides)} />);
  return {
    ...view,
    update: (next: Partial<DataExportCardsProps>) =>
      view.rerender(<DataExportCards {...props({ ...overrides, ...next })} />),
  };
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

function isChecked(label: string): boolean {
  return checkbox(label).getAttribute("aria-checked") === "true";
}

function isDisabled(element: HTMLElement): boolean {
  return (
    element.hasAttribute("disabled") ||
    element.getAttribute("aria-disabled") === "true" ||
    element.hasAttribute("data-disabled")
  );
}

function click(element: HTMLElement) {
  fireEvent.click(element);
}

function entries(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("li[data-export-state]")];
}

function describedBy(element: HTMLElement): HTMLElement | null {
  const id = element.getAttribute("aria-describedby");
  return id ? document.getElementById(id) : null;
}

function alertWith(text: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="alert"]')].find(
    (candidate) => candidate.textContent?.includes(text)
  );
}

function refusal(value: RequestRefusal) {
  calls.requestRefusal.mockReturnValue(value);
  calls.request.mockRejectedValue(new Error("recusado"));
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

function expectTitleBefore(first: string, second: string) {
  const titles = [...document.querySelectorAll("h3")].map(
    (heading) => heading.textContent
  );
  expect(titles).toContain(first);
  expect(titles).toContain(second);
  expect(titles.indexOf(first)).toBeLessThan(titles.indexOf(second));
}

describe("DataExportCards: a lista de cópias", () => {
  it("lê a lista uma vez ao abrir e não a lê de novo por voltar a conexão", async () => {
    const pending = deferred<readonly DataExportItem[]>();
    calls.list.mockReturnValue(pending.promise);
    const screen = mount();

    expect(calls.list).toHaveBeenCalledTimes(1);
    expect(button(REFRESH_BUTTON).getAttribute("aria-busy")).toBe("true");

    pending.resolve([]);
    await settle();

    expect(button(REFRESH_BUTTON).getAttribute("aria-busy")).toBe("false");
    expect(document.body.textContent).toContain(NO_EXPORTS_TEXT);

    screen.update({ online: false });
    screen.update({ online: true });
    await settle();

    expect(calls.list).toHaveBeenCalledTimes(1);
  });

  it("os formatos padrão são JSON e planilha; imagens só se a pessoa marcar", async () => {
    mount();
    await settle();

    expect(isChecked(JSON_LABEL)).toBe(true);
    expect(isChecked(CSV_LABEL)).toBe(true);
    expect(isChecked(IMAGES_LABEL)).toBe(false);
  });

  it("com cópia pronta na primeira leitura, Suas cópias vem antes de Pedir cópia; a leitura seguinte não troca a ordem", async () => {
    calls.list.mockResolvedValue([
      item("exp-0", "ready", {
        expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
        files: [{ name: "dados.json", ordinal: 1, sizeBytes: 2048 }],
      }),
    ]);
    mount();
    await settle();

    expectTitleBefore("Suas cópias", "Pedir cópia");

    calls.list.mockResolvedValue([item("exp-1", "expired")]);
    click(button(REFRESH_BUTTON));
    await settle();

    expectTitleBefore("Suas cópias", "Pedir cópia");
  });

  it("sem cópia pronta na primeira leitura, Pedir cópia vem primeiro e uma cópia que fica pronta depois não troca a ordem", async () => {
    calls.list.mockResolvedValue([item("exp-0", "expired")]);
    mount();
    await settle();

    expectTitleBefore("Pedir cópia", "Suas cópias");

    calls.list.mockResolvedValue([
      item("exp-1", "ready", {
        expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
        files: [{ name: "dados.json", ordinal: 1, sizeBytes: 2048 }],
      }),
    ]);
    click(button(REFRESH_BUTTON));
    await settle();

    expectTitleBefore("Pedir cópia", "Suas cópias");
  });

  it("depois de a primeira leitura falhar, a cópia pronta trazida por Atualizar lista não troca a ordem nem tira o foco", async () => {
    calls.list.mockRejectedValueOnce(new Error("sem rede"));
    mount();
    await settle();
    expectTitleBefore("Pedir cópia", "Suas cópias");
    const refresh = button(REFRESH_BUTTON);
    refresh.focus();

    calls.list.mockResolvedValue([
      item("exp-1", "ready", {
        expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
        files: [{ name: "dados.json", ordinal: 1, sizeBytes: 2048 }],
      }),
    ]);
    click(refresh);
    await settle();

    expect(entries()[0]?.getAttribute("data-export-state")).toBe("ready");
    expectTitleBefore("Pedir cópia", "Suas cópias");
    expect(document.activeElement).toBe(refresh);
  });

  it("com requestClosedText não há pedido, mas a lista continua sendo lida", async () => {
    mount({ requestClosedText: "Só o dono pede." });
    await settle();

    expect(document.body.textContent).toContain("Só o dono pede.");
    expect(document.body.textContent).not.toContain(REQUEST_BUTTON);
    expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
    expect(calls.list).toHaveBeenCalledTimes(1);
  });
});

describe("DataExportCards: pedir a cópia", () => {
  it("pede JSON e planilha por padrão e põe a cópia no topo, preparando", async () => {
    calls.list.mockResolvedValue([item("exp-0", "expired")]);
    calls.request.mockResolvedValue({ id: "exp-1" });
    mount();
    await settle();

    click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(1);
    expect(calls.request).toHaveBeenCalledWith(["json", "csv"]);
    expect(document.body.textContent).toContain(REQUEST_DONE_TEXT);
    const rows = entries();
    expect(rows.map((row) => row.getAttribute("data-export-state"))).toEqual([
      "preparing",
      "expired",
    ]);
    const asking = button(REQUEST_BUTTON);
    expect(asking.getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(asking)?.textContent).toBe(REQUEST_DONE_TEXT);
    expect(document.body.textContent).not.toContain(ALREADY_RUNNING_TEXT);
  });

  it("ao voltar com uma cópia preparando, o motivo do botão é a frase de espera, sem a confirmação", async () => {
    calls.list.mockResolvedValue([item("exp-0", "requested")]);
    mount();
    await settle();

    const asking = button(REQUEST_BUTTON);
    expect(asking.getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(asking)?.textContent).toBe(ALREADY_RUNNING_TEXT);
    expect(document.body.textContent).not.toContain(REQUEST_DONE_TEXT);
  });

  it("o formato sai na ordem do contrato, não na ordem dos cliques", async () => {
    calls.request.mockResolvedValue({ id: "exp-1" });
    mount();
    await settle();

    click(checkbox(IMAGES_LABEL));
    click(checkbox(JSON_LABEL));
    click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(1);
    expect(calls.request).toHaveBeenCalledWith(["csv", "images"]);
  });

  it("o formato desmarcado e marcado de novo volta ao seu lugar no contrato", async () => {
    calls.request.mockResolvedValue({ id: "exp-1" });
    mount();
    await settle();

    click(checkbox(JSON_LABEL));
    click(checkbox(IMAGES_LABEL));
    click(checkbox(JSON_LABEL));
    click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(1);
    expect(calls.request).toHaveBeenCalledWith(["json", "csv", "images"]);
  });

  it("sem formato marcado nada sai e o campo diz o motivo", async () => {
    mount();
    await settle();
    click(checkbox(JSON_LABEL));
    click(checkbox(CSV_LABEL));

    click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).not.toHaveBeenCalled();
    const fieldset = document.querySelector("fieldset");
    expect(fieldset).not.toBeNull();
    const reason = describedBy(fieldset as HTMLElement);
    expect(reason?.textContent).toContain(NO_FORMAT_TEXT);

    click(checkbox(JSON_LABEL));

    expect(document.body.textContent).not.toContain(NO_FORMAT_TEXT);
    expect(fieldset?.getAttribute("aria-describedby")).toBeNull();
  });

  it("o segundo toque antes do botão desligar não pede de novo", async () => {
    const pending = deferred<{ id: string }>();
    calls.request.mockReturnValue(pending.promise);
    mount();
    await settle();
    const asking = button(REQUEST_BUTTON);

    act(() => {
      asking.click();
      asking.click();
    });

    expect(calls.request).toHaveBeenCalledTimes(1);
    expect(button(REQUEST_BUTTON).getAttribute("aria-busy")).toBe("true");
    expect(isDisabled(checkbox(JSON_LABEL))).toBe(true);
    expect(isDisabled(checkbox(CSV_LABEL))).toBe(true);
    expect(isDisabled(checkbox(IMAGES_LABEL))).toBe(true);

    pending.resolve({ id: "exp-1" });
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(1);
    expect(isDisabled(checkbox(JSON_LABEL))).toBe(false);
  });

  it("a lista que chega depois do pedido não tira a cópia nova", async () => {
    const pending = deferred<readonly DataExportItem[]>();
    calls.list.mockReturnValue(pending.promise);
    calls.request.mockResolvedValue({ id: "exp-1" });
    mount();

    click(button(REQUEST_BUTTON));
    await settle();
    expect(entries()).toHaveLength(1);

    pending.resolve([]);
    await settle();

    expect(entries()).toHaveLength(1);
    expect(entries()[0]?.getAttribute("data-export-state")).toBe("preparing");
    expect(button(REFRESH_BUTTON).getAttribute("aria-busy")).toBe("false");
  });
});

describe("DataExportCards: a recusa do pedido", () => {
  it("a recusa que repetiria agora desliga o botão e o alerta é o motivo dele", async () => {
    refusal({ repeatsNow: true, text: "Já há uma cópia" });
    mount();
    await settle();

    click(button(REQUEST_BUTTON));
    await settle();

    const alert = alertWith("Já há uma cópia");
    expect(alert).toBeDefined();
    const asking = button(REQUEST_BUTTON);
    expect(asking.getAttribute("aria-disabled")).toBe("true");
    expect(describedBy(asking)).toBe(alert);

    click(asking);
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(1);
  });

  it("a recusa que não se repete sozinha deixa o botão ligado e não inventa cópia", async () => {
    refusal({ repeatsNow: false, text: "Não confirmado" });
    mount();
    await settle();

    click(button(REQUEST_BUTTON));
    await settle();

    expect(alertWith("Não confirmado")).toBeDefined();
    expect(button(REQUEST_BUTTON).getAttribute("aria-disabled")).toBeNull();
    expect(entries()).toHaveLength(0);

    click(button(REQUEST_BUTTON));
    await settle();

    expect(calls.request).toHaveBeenCalledTimes(2);
    expect(entries()).toHaveLength(0);
  });

  it("Atualizar com sucesso tira o alerta e religa o botão", async () => {
    refusal({ repeatsNow: true, text: "Já há uma cópia" });
    mount();
    await settle();
    click(button(REQUEST_BUTTON));
    await settle();
    expect(alertWith("Já há uma cópia")).toBeDefined();

    click(button(REFRESH_BUTTON));
    await settle();

    expect(calls.list).toHaveBeenCalledTimes(2);
    expect(alertWith("Já há uma cópia")).toBeUndefined();
    expect(button(REQUEST_BUTTON).getAttribute("aria-disabled")).toBeNull();
  });

  it("Atualizar que falha deixa o alerta e diz o motivo da lista", async () => {
    refusal({ repeatsNow: true, text: "Já há uma cópia" });
    mount();
    await settle();
    click(button(REQUEST_BUTTON));
    await settle();
    const failure = new Error("sem rede");
    calls.list.mockRejectedValue(failure);

    click(button(REFRESH_BUTTON));
    await settle();

    expect(calls.listRefusal).toHaveBeenCalledWith(failure);
    expect(document.body.textContent).toContain(`lista:${String(failure)}`);
    expect(alertWith("Já há uma cópia")).toBeDefined();
    expect(button(REQUEST_BUTTON).getAttribute("aria-disabled")).toBe("true");
  });
});

describe("DataExportCards: sem conexão", () => {
  it("pedir e Atualizar ficam desligados e nada sai", async () => {
    mount({ online: false });
    await settle();

    const asking = button(REQUEST_BUTTON);
    const refresh = button(REFRESH_BUTTON);
    expect(asking.getAttribute("aria-disabled")).toBe("true");
    expect(refresh.getAttribute("aria-disabled")).toBe("true");

    click(asking);
    click(refresh);
    await settle();

    expect(calls.request).not.toHaveBeenCalled();
    expect(calls.list).toHaveBeenCalledTimes(1);
  });

  it("o clique no arquivo de uma cópia pronta só é cancelado sem conexão", async () => {
    calls.list.mockResolvedValue([
      item("exp-9", "ready", {
        expiresAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
        files: [{ name: "dados.json", ordinal: 1, sizeBytes: 2048 }],
      }),
    ]);
    const screen = mount({ online: false });
    await settle();
    const link = () =>
      document.querySelector<HTMLAnchorElement>('a[href="/files/exp-9/1"]');
    expect(link()?.getAttribute("aria-disabled")).toBe("true");
    const offlineNotCancelled = fireEvent.click(link() as HTMLAnchorElement);

    screen.update({ online: true });
    let defaultPrevented = true;
    const watch = (event: Event) => {
      ({ defaultPrevented } = event);
      event.preventDefault();
    };
    document.addEventListener("click", watch);
    fireEvent.click(link() as HTMLAnchorElement);
    document.removeEventListener("click", watch);

    expect(offlineNotCancelled).toBe(false);
    expect(link()?.getAttribute("aria-disabled")).toBeNull();
    expect(defaultPrevented).toBe(false);
  });
});
