// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportRun, ImportStop } from "../product-import-send";
import { IMPORT_PICK_BUTTON_ID } from "./import-file-step";
import {
  IMPORT_OFFLINE_ID,
  importStepText,
  OFFLINE_DETAIL,
  OFFLINE_DETAIL_AFTER,
  OFFLINE_DETAIL_RUN,
} from "./import-frame";
import {
  busyPauseText,
  importButtonLabel,
  importTemplateCsv,
  stockText,
} from "./import-model";
import { ProductImportDialog } from "./product-import-dialog";

const PRODUCTS = /^Cadastrar produtos novos/;
const RECEIPTS = /^Dar entrada em produtos que já existem/;
const TIME_ZONE = "America/Sao_Paulo";
const PAUSE_UNTIL = Date.parse("2026-11-10T15:01:00Z");
const connection = { online: true };
const namesExisting = vi.fn();
const readPlan = vi.fn();
const runImport = vi.fn();

vi.mock("../../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: true,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    product: {
      namesExisting: (input: unknown) => namesExisting(input),
    },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (run: ImportRun, options: RunOptions) => runImport(run, options),
}));

interface RunOptions {
  onPause: (resumeAt: number | null) => void;
  signal: AbortSignal;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const onClose = vi.fn();
const onClosed = vi.fn();
const onEntered = vi.fn();
const onShowProducts = vi.fn();

type Props = ComponentProps<typeof ProductImportDialog>;

function dialog(open = true) {
  const props: Props = {
    categories: [],
    finalFocus: () => true,
    onClose,
    onClosed,
    onEntered,
    onShowProducts,
    open,
  };
  return <ProductImportDialog {...props} />;
}

function csvFile(rows = "Camiseta\n"): File {
  return new File([`${importTemplateCsv()}${rows}`], "produtos.csv", {
    type: "text/csv",
  });
}

async function chooseFile(
  user: ReturnType<typeof userEvent.setup>,
  file = csvFile()
) {
  await user.upload(screen.getByLabelText("Escolher arquivo"), file);
}

async function toPreview(
  user: ReturnType<typeof userEvent.setup>,
  file = csvFile()
) {
  await chooseFile(user, file);
  await user.click(screen.getByRole("button", { name: "Ver a prévia" }));
  await screen.findByText(importStepText("preview"));
}

async function toRunning(
  user: ReturnType<typeof userEvent.setup>,
  file = csvFile()
) {
  await toPreview(user, file);
  await user.click(screen.getByRole("button", { name: importButtonLabel(1) }));
  await screen.findByText(importStepText("running"));
}

function enterEveryRow(run: ImportRun): ImportStop {
  for (const row of run.rows) {
    run.results.set(row.rowNumber, {
      productId: "0192f2a0-0000-7000-8000-000000000001",
      rowNumber: row.rowNumber,
      status: "created",
    });
  }
  run.nextIndex = run.rows.length;
  return { kind: "done" };
}

async function importAcrossTimes(startedAt: Date, finishedAt: Date) {
  vi.useFakeTimers({ now: startedAt, toFake: ["Date"] });
  const user = userEvent.setup();
  const pending = deferred<ImportStop>();
  runImport.mockImplementation((run: ImportRun) => {
    pending.promise.then(() => enterEveryRow(run));
    return pending.promise;
  });
  render(dialog());
  await toPreview(user, csvFile("Camiseta,10,5,3\n"));
  await user.click(screen.getByRole("button", { name: importButtonLabel(1) }));
  await screen.findByText(importStepText("running"));

  vi.setSystemTime(finishedAt);
  pending.resolve({ kind: "done" });
  await screen.findByText(importStepText("result"));
}

const stepBodyFocused = () =>
  document.activeElement?.getAttribute("tabindex") === "-1" &&
  document.activeElement.parentElement?.getAttribute("data-slot") ===
    "dialog-body";
const offlineNotice = () => document.getElementById(IMPORT_OFFLINE_ID);
const closeButton = () => screen.queryByRole("button", { name: "Fechar" });

beforeEach(() => {
  connection.online = true;
  namesExisting.mockReset();
  namesExisting.mockResolvedValue({ names: [] });
  readPlan.mockReset();
  readPlan.mockResolvedValue(null);
  runImport.mockReset();
  runImport.mockImplementation((run: ImportRun) =>
    Promise.resolve(enterEveryRow(run))
  );
  for (const handler of [onClose, onClosed, onEntered, onShowProducts]) {
    handler.mockReset();
  }
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ProductImportDialog: o passo do arquivo e o Cancelar", () => {
  it("abre no passo 1 com o foco em Escolher arquivo, com Cancelar e ×, e o Esc fecha uma vez", async () => {
    const user = userEvent.setup();
    render(dialog());
    expect(
      screen.getByRole("heading", { name: "Importar planilha" })
    ).toBeTruthy();
    expect(screen.getByText(importStepText("file"))).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.getElementById(IMPORT_PICK_BUTTON_ID)
      )
    );
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeTruthy();
    expect(closeButton()).not.toBeNull();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Cancelar com um arquivo escolhido fecha e joga o arquivo fora", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseFile(user);
    expect(screen.getByText("produtos.csv")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
    expect(screen.queryByText("produtos.csv")).toBeNull();
  });
});

describe("ProductImportDialog: sem conexão", () => {
  it("diz a frase de cada passo e o aviso some quando a conexão volta", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    expect(offlineNotice()).toBeNull();

    connection.online = false;
    rerender(dialog());
    expect(offlineNotice()?.textContent).toContain(OFFLINE_DETAIL);

    connection.online = true;
    rerender(dialog());
    expect(offlineNotice()).toBeNull();

    await toPreview(user);
    connection.online = false;
    rerender(dialog());
    expect(offlineNotice()?.textContent).toContain(OFFLINE_DETAIL);

    connection.online = true;
    rerender(dialog());
    expect(offlineNotice()).toBeNull();
  });

  it("na execução e no resultado cada um tem a sua frase", async () => {
    const user = userEvent.setup();
    const pending = deferred<ImportStop>();
    runImport.mockImplementation((run: ImportRun) => {
      pending.promise.then(() => enterEveryRow(run));
      return pending.promise;
    });
    const { rerender } = render(dialog());
    await toRunning(user);
    expect(offlineNotice()).toBeNull();

    connection.online = false;
    rerender(dialog());
    expect(offlineNotice()?.textContent).toContain(OFFLINE_DETAIL_RUN);
    expect(offlineNotice()?.textContent).not.toContain(OFFLINE_DETAIL);

    connection.online = true;
    rerender(dialog());
    pending.resolve({ kind: "done" });
    await screen.findByText(importStepText("result"));

    connection.online = false;
    rerender(dialog());
    expect(offlineNotice()?.textContent).toContain(OFFLINE_DETAIL_AFTER);
    expect(offlineNotice()?.textContent).not.toContain(OFFLINE_DETAIL_RUN);
    expect(offlineNotice()?.textContent).not.toContain(OFFLINE_DETAIL);
  });
});

describe("ProductImportDialog: a execução", () => {
  it("com as linhas a caminho nada fecha, o foco vai ao corpo do passo e, no resultado, o × e o Esc voltam e a página é avisada", async () => {
    const user = userEvent.setup();
    const pending = deferred<ImportStop>();
    runImport.mockImplementation((run: ImportRun) => {
      pending.promise.then(() => enterEveryRow(run));
      return pending.promise;
    });
    render(dialog());
    await toPreview(user);
    await waitFor(() => expect(stepBodyFocused()).toBe(true));

    await user.click(
      screen.getByRole("button", { name: importButtonLabel(1) })
    );
    await screen.findByText(importStepText("running"));
    expect(closeButton()).toBeNull();
    await waitFor(() => expect(stepBodyFocused()).toBe(true));

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    pending.resolve({ kind: "done" });
    await screen.findByText(importStepText("result"));
    expect(onEntered).toHaveBeenCalled();
    expect(closeButton()).not.toBeNull();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("o Parar depois desta linha volta ao estado inicial quando a importação continua", async () => {
    const user = userEvent.setup();
    const first = deferred<ImportStop>();
    const second = deferred<ImportStop>();
    runImport
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    render(dialog());
    await toRunning(user);

    await user.click(
      screen.getByRole("button", { name: "Parar depois desta linha" })
    );
    expect(
      screen.getByRole("button", { name: "Parando depois desta linha…" })
    ).toBeTruthy();
    first.resolve({ kind: "aborted" });
    await user.click(
      await screen.findByRole("button", { name: "Continuar de onde parou" })
    );
    expect(
      await screen.findByRole("button", { name: "Parar depois desta linha" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Parando depois desta linha…" })
    ).toBeNull();
    second.resolve({ kind: "aborted" });
  });

  it("a pausa do regime que segue sozinha também não deixa fechar", async () => {
    const user = userEvent.setup();
    const pending = deferred<ImportStop>();
    runImport.mockImplementation((run: ImportRun, options: RunOptions) => {
      options.onPause(PAUSE_UNTIL);
      pending.promise.then(() => enterEveryRow(run));
      return pending.promise;
    });
    render(dialog());
    await toPreview(user);
    await user.click(
      screen.getByRole("button", { name: importButtonLabel(1) })
    );
    await screen.findByText(importStepText("running"));
    await screen.findByText(busyPauseText(PAUSE_UNTIL, TIME_ZONE));
    expect(closeButton()).toBeNull();

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    pending.resolve({ kind: "done" });
    await screen.findByText(importStepText("result"));
  });
});

describe("ProductImportDialog: depois do resultado", () => {
  it("Ver os produtos diz quantos entraram; fechado de vez, a próxima abertura recomeça", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await toPreview(user);
    await user.click(
      screen.getByRole("button", { name: importButtonLabel(1) })
    );
    await screen.findByText(importStepText("result"));

    await user.click(screen.getByRole("button", { name: "Ver os produtos" }));
    expect(onShowProducts).toHaveBeenCalledWith(1);

    rerender(dialog(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    rerender(dialog(true));
    expect(await screen.findByText(importStepText("file"))).toBeTruthy();
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
  });

  it("fechado no meio, com o arquivo escolhido ou na prévia, a próxima abertura guarda o trabalho", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await chooseFile(user);

    rerender(dialog(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    rerender(dialog(true));
    expect(await screen.findByText("produtos.csv")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Ver a prévia" }));
    await screen.findByText(importStepText("preview"));
    rerender(dialog(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(2));
    rerender(dialog(true));
    expect(await screen.findByText(importStepText("preview"))).toBeTruthy();
  });

  it("uma importação que passou da meia-noite de São Paulo diz que o estoque levou a data de cada linha", async () => {
    await importAcrossTimes(
      new Date("2026-11-11T02:30:00Z"),
      new Date("2026-11-11T03:30:00Z")
    );
    expect(screen.getByText(stockText(false))).toBeTruthy();
    expect(screen.queryByText(stockText(true))).toBeNull();
  });

  it("uma importação no mesmo dia diz que o estoque levou a data de hoje", async () => {
    await importAcrossTimes(
      new Date("2026-11-11T02:30:00Z"),
      new Date("2026-11-11T02:50:00Z")
    );
    expect(screen.getByText(stockText(true))).toBeTruthy();
    expect(screen.queryByText(stockText(false))).toBeNull();
  });
});

describe("ProductImportDialog: a escolha do que a planilha faz", () => {
  function mode(name: RegExp) {
    return screen.getByRole("radio", { name });
  }

  it("as setas trocam a escolha nos dois sentidos e o foco fica no rádio marcado", async () => {
    const user = userEvent.setup();
    render(dialog());
    await user.click(mode(PRODUCTS));
    expect(document.activeElement).toBe(mode(PRODUCTS));

    await user.keyboard("{ArrowDown}");
    await waitFor(() =>
      expect(mode(RECEIPTS).getAttribute("aria-checked")).toBe("true")
    );
    expect(document.activeElement).toBe(mode(RECEIPTS));

    await user.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(mode(PRODUCTS).getAttribute("aria-checked")).toBe("true")
    );
    expect(document.activeElement).toBe(mode(PRODUCTS));
  });

  it("Cancelar depois de escolher dar entrada volta a abrir em Cadastrar produtos novos", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await user.click(mode(RECEIPTS));
    expect(mode(RECEIPTS).getAttribute("aria-checked")).toBe("true");

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(dialog(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    rerender(dialog(true));
    expect(mode(PRODUCTS).getAttribute("aria-checked")).toBe("true");
    expect(mode(RECEIPTS).getAttribute("aria-checked")).toBe("false");
  });

  it("Cancelar depois de trocar de modo joga fora o arquivo escolhido no outro", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await chooseFile(user);
    await user.click(mode(RECEIPTS));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    rerender(dialog(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    rerender(dialog(true));
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
    expect(screen.queryByText("produtos.csv")).toBeNull();
  });
});
