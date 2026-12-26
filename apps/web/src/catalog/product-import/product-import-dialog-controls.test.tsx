// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { IMPORT_MAX_ROWS } from "../product-import-csv";
import type { ImportRun, ImportStop } from "../product-import-send";
import { IMPORT_PICK_BUTTON_ID } from "./import-file-step";
import { importStepText } from "./import-frame";
import {
  busyPauseText,
  importButtonLabel,
  importTemplateCsv,
} from "./import-model";
import { ProductImportDialog } from "./product-import-dialog";

const RECEIPTS = /^Dar entrada em produtos que já existem/;
const PRODUCTS = /^Cadastrar produtos novos/;
const SKIP_SECOND_ROW = "Pular a linha 3";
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

const onClose = vi.fn();
const onClosed = vi.fn();
const onEntered = vi.fn();
const onShowProducts = vi.fn();

type Props = ComponentProps<typeof ProductImportDialog>;

function dialog(extra: Partial<Props> = {}) {
  return (
    <ProductImportDialog
      categories={[]}
      finalFocus={defaultFocus}
      onClose={onClose}
      onClosed={onClosed}
      onEntered={onEntered}
      onShowProducts={onShowProducts}
      open
      {...extra}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

const defaultFocus = () => true;

function csvFile(rows = "Camiseta\n"): File {
  return new File([`${importTemplateCsv()}${rows}`], "produtos.csv", {
    type: "text/csv",
  });
}

function button(name: string) {
  return screen.getByRole("button", { name });
}

function radio(name: RegExp) {
  return screen.getByRole("radio", { name });
}

async function chooseFile(user: User, file = csvFile()) {
  await user.upload(screen.getByLabelText("Escolher arquivo"), file);
}

async function toPreview(user: User, file = csvFile()) {
  await chooseFile(user, file);
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
}

async function send(user: User, rows = 1) {
  await user.click(button(importButtonLabel(rows)));
}

function created(run: ImportRun): ImportStop {
  for (const row of run.rows.slice(run.nextIndex)) {
    run.results.set(row.rowNumber, {
      productId: "0192f2a0-0000-7000-8000-000000000001",
      rowNumber: row.rowNumber,
      status: "created",
    });
  }
  run.nextIndex = run.rows.length;
  return { kind: "done" };
}

/** A run that stays on its way until it is told to stop, as the real one does after the row in flight. */
function stopsWhenAsked(_run: ImportRun, options: RunOptions) {
  return new Promise<ImportStop>((resolve) => {
    options.signal.addEventListener("abort", () =>
      resolve({ kind: "aborted" })
    );
  });
}

beforeEach(() => {
  connection.online = true;
  namesExisting.mockReset();
  namesExisting.mockResolvedValue({ names: [] });
  readPlan.mockReset();
  readPlan.mockResolvedValue(null);
  runImport.mockReset();
  runImport.mockImplementation((run: ImportRun) =>
    Promise.resolve(created(run))
  );
  for (const handler of [onClose, onClosed, onEntered, onShowProducts]) {
    handler.mockReset();
  }
});

afterEach(cleanup);

describe("Importar planilha: o arquivo", () => {
  it("enquanto lê, o botão diz que está lendo e a escolha do que a planilha faz fica travada", async () => {
    const user = userEvent.setup();
    namesExisting.mockReturnValue(new Promise(() => undefined));
    render(dialog());
    await chooseFile(user);
    await user.click(button("Ver a prévia"));

    expect(button("Lendo o arquivo…").getAttribute("aria-disabled")).toBe(
      "true"
    );
    await user.click(radio(RECEIPTS));
    expect(radio(PRODUCTS).getAttribute("aria-checked")).toBe("true");
    expect(radio(RECEIPTS).getAttribute("aria-checked")).toBe("false");
  });

  it("o nome do arquivo é anunciado, e o botão de escolher descreve o arquivo e o limite", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseFile(user);

    expect(screen.getByRole("status").textContent).toBe("produtos.csv");
    const described = document
      .getElementById(IMPORT_PICK_BUTTON_ID)
      ?.getAttribute("aria-describedby")
      ?.split(" ")
      .map((id) => document.getElementById(id)?.textContent)
      .join(" ");
    expect(described).toContain("produtos.csv");
    expect(described).toContain(`até ${IMPORT_MAX_ROWS} linhas`);
  });

  it("o diálogo já montado abre em Dar entrada quando o endereço passa a pedir a entrada", () => {
    const { rerender } = render(dialog({ open: false }));
    rerender(dialog({ openIn: "receipts" }));
    expect(radio(RECEIPTS).getAttribute("aria-checked")).toBe("true");
  });

  it("Voltar da prévia leva ao passo do arquivo, com o arquivo ainda escolhido", async () => {
    const user = userEvent.setup();
    render(dialog());
    await toPreview(user);
    await user.click(button("Voltar"));

    expect(screen.getByText(importStepText("file"))).toBeTruthy();
    expect(screen.getByText("produtos.csv")).toBeTruthy();
    expect(button("Ver a prévia")).toBeTruthy();
  });
});

describe("Importar planilha: a execução", () => {
  it("se a conexão cai, para depois da linha a caminho e deixa o Continuar desligado", async () => {
    const user = userEvent.setup();
    runImport.mockImplementation(stopsWhenAsked);
    const { rerender } = render(dialog());
    await toPreview(user);
    await send(user);

    connection.online = false;
    rerender(dialog());

    const resume = await screen.findByRole("button", {
      name: "Continuar de onde parou",
    });
    expect(resume.getAttribute("aria-disabled")).toBe("true");
    await user.click(resume);
    expect(runImport).toHaveBeenCalledTimes(1);
  });

  it("na pausa em que o Polaris está ocupado, o foco continua no botão de parar", async () => {
    const user = userEvent.setup();
    let options: RunOptions | undefined;
    runImport.mockImplementation((_run: ImportRun, given: RunOptions) => {
      options = given;
      return new Promise(() => undefined);
    });
    render(dialog());
    await toPreview(user);
    await send(user);
    const stop = button("Parar depois desta linha");
    act(() => stop.focus());

    act(() => options?.onPause(PAUSE_UNTIL));

    expect(
      screen.getByText(busyPauseText(PAUSE_UNTIL, TIME_ZONE))
    ).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Parar a importação");
  });

  it("Ver o resultado encerra a importação pausada", async () => {
    const user = userEvent.setup();
    runImport.mockResolvedValue({ kind: "rate_limited" });
    render(dialog());
    await toPreview(user);
    await send(user);
    await user.click(
      await screen.findByRole("button", { name: "Ver o resultado" })
    );

    expect(screen.getByText(importStepText("result"))).toBeTruthy();
  });

  it("Pular a linha deixa de fora a que ficou sem resposta e segue da próxima", async () => {
    const user = userEvent.setup();
    let calls = 0;
    runImport.mockImplementation((run: ImportRun) => {
      calls += 1;
      if (calls === 1) {
        const [first] = run.rows;
        if (first) {
          run.results.set(first.rowNumber, {
            productId: "0192f2a0-0000-7000-8000-000000000001",
            rowNumber: first.rowNumber,
            status: "created",
          });
          run.nextIndex = 1;
        }
        return Promise.resolve({ kind: "interrupted" });
      }
      return Promise.resolve(
        run.nextIndex === 2 ? created(run) : { kind: "interrupted" }
      );
    });
    render(dialog());
    await toPreview(user, csvFile("Camiseta\nCalça\nMeia\n"));
    await send(user, 3);

    await user.click(
      await screen.findByRole("button", { name: SKIP_SECOND_ROW })
    );

    await screen.findByText(importStepText("result"));
    expect(screen.getByText("Importamos 2 produtos.")).toBeTruthy();
    expect(
      screen.getByText("1 linha não foi confirmada", { exact: false })
    ).toBeTruthy();
  });

  it("parada no limite do plano, o resultado mostra o uso e o Conhecer o Pro", async () => {
    const user = userEvent.setup();
    // the preview reads the plan first; the result reads it again, as it is after the server stopped
    readPlan.mockResolvedValueOnce(null).mockResolvedValue({
      limits: { goals: 1, images: 5, variants: 50 },
      state: "free",
      usage: { goals: 0, images: 0, variants: 50 },
    });
    runImport.mockImplementation((run: ImportRun) => {
      for (const row of run.rows) {
        run.results.set(row.rowNumber, {
          rowNumber: row.rowNumber,
          status: "limit_reached",
        });
      }
      run.nextIndex = run.rows.length;
      return Promise.resolve({ kind: "limit_reached" });
    });
    render(dialog());
    await toPreview(user);
    await send(user);

    expect(
      await screen.findByRole("link", { name: "Conhecer o Pro" })
    ).toBeTruthy();
    expect(
      screen.getByText("Você usa 50 de 50 variantes no plano Free.")
    ).toBeTruthy();
  });
});

describe("Importar planilha: fechar e recomeçar", () => {
  it("Importar outro arquivo volta ao passo do arquivo, sem o anterior", async () => {
    const user = userEvent.setup();
    render(dialog());
    await toPreview(user);
    await send(user);
    await user.click(
      await screen.findByRole("button", { name: "Importar outro arquivo" })
    );

    expect(screen.getByText(importStepText("file"))).toBeTruthy();
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
  });

  it("um toque fora do diálogo não o fecha", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseFile(user);
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(overlay).not.toBeNull();

    await user.click(overlay as Element);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("ao fechar, o foco volta para quem a página indica", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    onTestFinished(() => opener.remove());
    const finalFocus = () => opener;
    const { rerender } = render(dialog({ finalFocus }));
    await waitFor(() =>
      expect(document.activeElement?.id).toBe(IMPORT_PICK_BUTTON_ID)
    );

    rerender(dialog({ finalFocus, open: false }));

    await waitFor(() => expect(document.activeElement === opener).toBe(true));
  });
});
