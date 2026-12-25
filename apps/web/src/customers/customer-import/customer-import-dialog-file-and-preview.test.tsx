// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CustomerImportDialog,
  type CustomerImportDialogProps,
} from "./customer-import-dialog";

const api = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn() }));
const connection = vi.hoisted(() => ({ online: true }));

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
  orpcClient: { customer: { create: api.create, list: api.list } },
}));
vi.mock("../../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const LINES_IN_FILE = /no arquivo$/;
const DURATION = /leva cerca de/;
const PREVIEW_START = /^6 linhas no arquivo/;
const NEEDS_CONNECTION = /Importar precisa de conexão/;
const EXISTS_TAB = /^Já existem/;
const HEADER = "Nome;Telefone;E-mail;Observações";
const MIXED = [
  HEADER,
  "Ana;11911111111;;",
  "Bia;;bia@x.com;",
  "Caio;11922222222;;",
  "Duda;11900000001;;",
  "Eli;11911111111;;",
  "Fabio;;;",
].join("\n");
const ONE_NEW = [HEADER, "Ana;11911111111;;"].join("\n");
const ONLY_EXISTING = [HEADER, "Duda;11900000001;;"].join("\n");
const NOTHING =
  "Nenhuma linha vai entrar. Confira os erros e os clientes que já existem abaixo.";
const NEEDS_FILE = "Escolha um arquivo primeiro.";

function props(): CustomerImportDialogProps {
  return {
    finalFocus: () => true,
    onClose: vi.fn(),
    onClosed: vi.fn(),
    onEntered: vi.fn(),
    onShowCustomers: vi.fn(),
    open: true,
  };
}

function csvFile(csv: string): File {
  return new File([csv], "clientes.csv", { type: "text/csv" });
}

async function choose(file: File) {
  const input = screen
    .getByRole("dialog")
    .querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error("file input missing");
  }
  await userEvent.upload(input, file);
}

function previewButton() {
  return screen.getByRole("button", { name: "Ver a prévia" });
}

async function toPreview(csv: string) {
  await choose(csvFile(csv));
  await userEvent.click(previewButton());
  await screen.findByText(LINES_IN_FILE);
}

function tabNames(): (string | null)[] {
  return screen.getAllByRole("tab").map((tab) => tab.textContent);
}

beforeEach(() => {
  connection.online = true;
  api.create.mockReset();
  api.create.mockResolvedValue({});
  api.list.mockReset();
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      customers:
        status === "active" ? [{ email: null, phone: "11900000001" }] : [],
    })
  );
});

afterEach(cleanup);

describe("o passo do arquivo", () => {
  it("o botão desligado aponta para o motivo, e durante a leitura para o arquivo", async () => {
    api.list.mockImplementation(() => new Promise(() => undefined));
    render(<CustomerImportDialog {...props()} />);
    expect(
      screen.getByRole("button", {
        description: NEEDS_FILE,
        name: "Ver a prévia",
      })
    ).toBeTruthy();

    await choose(csvFile(ONE_NEW));
    await userEvent.click(previewButton());
    expect(
      screen.getByRole("button", {
        description: "clientes.csv",
        name: "Lendo o arquivo…",
      })
    ).toBeTruthy();
  });

  it("um segundo toque durante a leitura não pede os clientes de novo", async () => {
    api.list.mockImplementation(() => new Promise(() => undefined));
    render(<CustomerImportDialog {...props()} />);
    await choose(csvFile(ONE_NEW));
    await userEvent.click(previewButton());
    const reading = screen.getByRole("button", { name: "Lendo o arquivo…" });
    await userEvent.click(reading);

    expect(reading.getAttribute("aria-disabled")).toBe("true");
    // one read of the active customers and one of the archived
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("escolher o mesmo arquivo de novo recomeça e tira o problema da vez anterior", async () => {
    render(<CustomerImportDialog {...props()} />);
    const file = csvFile("Apelido;Telefone\nAna;1\n");
    await choose(file);
    await userEvent.click(previewButton());
    await screen.findByText('O arquivo precisa de uma coluna "Nome".');

    await choose(file);

    expect(
      screen.queryByText('O arquivo precisa de uma coluna "Nome".')
    ).toBeNull();
  });

  it("mostra o nome do arquivo escolhido", async () => {
    render(<CustomerImportDialog {...props()} />);
    await choose(csvFile(ONE_NEW));

    expect(screen.getByText("clientes.csv")).toBeTruthy();
    expect(screen.queryByText("Nenhum arquivo escolhido")).toBeNull();
  });

  it("com o arquivo escolhido, perder a conexão desliga a prévia e não lê a loja", async () => {
    const view = render(<CustomerImportDialog {...props()} />);
    await choose(csvFile(ONE_NEW));
    connection.online = false;
    view.rerender(<CustomerImportDialog {...props()} />);

    expect(previewButton().getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(previewButton());
    expect(api.list).not.toHaveBeenCalled();
  });

  it("sem conexão e sem arquivo, diz só o motivo da conexão", () => {
    connection.online = false;
    render(<CustomerImportDialog {...props()} />);

    expect(
      screen.getByRole("button", {
        description: NEEDS_CONNECTION,
        name: "Ver a prévia",
      })
    ).toBeTruthy();
    expect(screen.queryByText(NEEDS_FILE)).toBeNull();
  });

  it("Cancelar descarta o arquivo: ao reabrir, nenhum está escolhido", async () => {
    const view = render(<CustomerImportDialog {...props()} />);
    await choose(csvFile(ONE_NEW));
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    view.rerender(<CustomerImportDialog {...props()} open={false} />);
    view.rerender(<CustomerImportDialog {...props()} />);

    expect(await screen.findByText("Nenhum arquivo escolhido")).toBeTruthy();
    expect(screen.queryByText("clientes.csv")).toBeNull();
  });
});

describe("a prévia", () => {
  it("leva o foco para o começo do passo", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(MIXED);

    expect(document.activeElement?.textContent).toMatch(PREVIEW_START);
  });

  it("cada filtro conta as suas linhas", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(MIXED);

    expect(tabNames()).toEqual(["Todas (6)", "Com erro (2)", "Já existem (1)"]);
  });

  it("sem cliente repetido na loja, não oferece o filtro dos que já existem", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview([HEADER, "Ana;11911111111;;", "Fabio;;;"].join("\n"));

    expect(screen.queryByRole("tab", { name: EXISTS_TAB })).toBeNull();
  });

  it("com linhas para criar, diz quanto leva e não que nada vai entrar", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(ONE_NEW);

    expect(screen.getByText(DURATION)).toBeTruthy();
    expect(screen.queryByText(NOTHING)).toBeNull();
  });

  it("sem nenhuma linha para criar, diz que nada vai entrar e o botão aponta para a frase", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(ONLY_EXISTING);

    expect(screen.queryByText(DURATION)).toBeNull();
    expect(
      screen.getByRole("button", {
        description: NOTHING,
        name: "Criar 0 clientes",
      })
    ).toBeTruthy();
  });

  it("perder a conexão desliga a confirmação e nada é criado", async () => {
    const view = render(<CustomerImportDialog {...props()} />);
    await toPreview(ONE_NEW);
    connection.online = false;
    view.rerender(<CustomerImportDialog {...props()} />);
    const confirm = screen.getByRole("button", { name: "Criar 1 cliente" });

    expect(confirm.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(confirm);
    expect(screen.getByText("Passo 2 de 4 · Prévia")).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });
});
