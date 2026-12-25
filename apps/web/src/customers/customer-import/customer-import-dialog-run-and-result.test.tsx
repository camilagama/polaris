// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CustomerImportDialog,
  type CustomerImportDialogProps,
} from "./customer-import-dialog";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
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
  orpcClient: {
    customer: {
      create: api.create,
      findPossibleDuplicates: api.findPossibleDuplicates,
      list: api.list,
    },
  },
}));
vi.mock("../../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));
vi.mock("../../catalog/product-import-send", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../catalog/product-import-send")
  >()),
  IMPORT_CALL_INTERVAL_MS: 0,
}));

const LINES_IN_FILE = /no arquivo$/;
const DOWNLOAD = /^Baixar/;
const SKIP = /^Pular a linha/;
const HEADER = "Nome;Telefone;E-mail;Observações";
const THREE = [
  HEADER,
  "Ana;11911111111;;",
  "Bia;11922222222;;",
  "Caio;11933333333;;",
].join("\n");
const REFUSED_ADVICE = "O que entrou fica. Confira antes de continuar.";

function props(
  overrides: Partial<CustomerImportDialogProps> = {}
): CustomerImportDialogProps {
  return {
    finalFocus: () => true,
    onClose: vi.fn(),
    onClosed: vi.fn(),
    onEntered: vi.fn(),
    onShowCustomers: vi.fn(),
    open: true,
    ...overrides,
  };
}

function dialogText(): string {
  return screen.getByRole("dialog").textContent ?? "";
}

async function confirmImport() {
  const input = screen
    .getByRole("dialog")
    .querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error("file input missing");
  }
  await userEvent.upload(
    input,
    new File([THREE], "clientes.csv", { type: "text/csv" })
  );
  await userEvent.click(screen.getByRole("button", { name: "Ver a prévia" }));
  await screen.findByText(LINES_IN_FILE);
  await userEvent.click(
    screen.getByRole("button", { name: "Criar 3 clientes" })
  );
}

function holdNextCreate(): () => void {
  let release: () => void = () => undefined;
  api.create.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({});
      })
  );
  return () => release();
}

async function stopDuringFirstRow() {
  const release = holdNextCreate();
  await confirmImport();
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  await userEvent.click(
    screen.getByRole("button", { name: "Parar depois desta linha" })
  );
  return release;
}

/** The second row never gets an answer, so the run pauses there as interrupted. */
async function interruptAtSecondRow() {
  api.create.mockResolvedValueOnce({});
  api.create.mockRejectedValue(new TypeError("Failed to fetch"));
  await confirmImport();
  await screen.findByRole("button", { name: "Pular a linha 3" });
}

beforeEach(() => {
  connection.online = true;
  api.create.mockReset();
  api.create.mockResolvedValue({});
  api.findPossibleDuplicates.mockReset();
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("durante a importação", () => {
  it("não oferece Fechar, e Esc não fecha a janela", async () => {
    const onClose = vi.fn();
    holdNextCreate();
    render(<CustomerImportDialog {...props({ onClose })} />);
    await confirmImport();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));

    expect(screen.queryByRole("button", { name: "Fechar" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Parar avisa que vai parar e para depois da linha que já foi", async () => {
    render(<CustomerImportDialog {...props()} />);
    const release = await stopDuringFirstRow();

    const stopping = screen.getByRole("button", {
      name: "Parando depois desta linha…",
    });
    expect(stopping.getAttribute("aria-disabled")).toBe("true");

    release();
    await screen.findByText(
      "Importação parada. 1 cliente entrou; 2 faltam.",
      undefined,
      { timeout: 3000 }
    );
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: SKIP })).toBeNull();
    expect(screen.queryByText(REFUSED_ADVICE)).toBeNull();
  });

  it("ao continuar depois de parar, o botão de parar volta a valer", async () => {
    render(<CustomerImportDialog {...props()} />);
    const release = await stopDuringFirstRow();
    release();
    await screen.findByRole("button", { name: "Continuar de onde parou" });
    holdNextCreate();
    await userEvent.click(
      screen.getByRole("button", { name: "Continuar de onde parou" })
    );

    const stop = await screen.findByRole("button", {
      name: "Parar depois desta linha",
    });
    expect(stop.getAttribute("aria-disabled")).toBeNull();
  });

  it("numa recusa da loja, diz que o que entrou fica", async () => {
    api.create.mockResolvedValueOnce({});
    api.create.mockRejectedValue(
      Object.assign(new Error("forbidden"), { code: "FORBIDDEN" })
    );
    render(<CustomerImportDialog {...props()} />);
    await confirmImport();

    expect(await screen.findByText(REFUSED_ADVICE)).toBeTruthy();
  });

  it("sem conexão, Pular a linha não faz nada", async () => {
    const view = render(<CustomerImportDialog {...props()} />);
    await interruptAtSecondRow();
    const calls = api.create.mock.calls.length;
    connection.online = false;
    view.rerender(<CustomerImportDialog {...props()} />);
    const skip = screen.getByRole("button", { name: "Pular a linha 3" });

    expect(skip.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(skip);
    expect(dialogText()).toContain("O Polaris não respondeu a esta linha.");
    expect(
      screen.getByRole("button", { name: "Pular a linha 3" })
    ).toBeTruthy();
    expect(api.create).toHaveBeenCalledTimes(calls);
  });
});

describe("o resultado", () => {
  it("avisa das linhas que ficaram sem confirmação e entrega o arquivo delas", async () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:x";
    });
    render(<CustomerImportDialog {...props()} />);
    const release = await stopDuringFirstRow();
    release();
    await userEvent.click(
      await screen.findByRole("button", { name: "Ver o resultado" })
    );

    expect(dialogText()).toContain(
      "2 linhas não foram confirmadas: confira na lista de clientes antes de enviar de novo."
    );
    await userEvent.click(screen.getByRole("button", { name: DOWNLOAD }));
    expect(blobs).toHaveLength(1);
    const text = await blobs[0]?.text();
    expect(text).toContain("Bia");
    expect(text).toContain("Caio");
    expect(text).not.toContain("Ana");
  });

  it("quando tudo entra, não oferece arquivo de linhas que falharam", async () => {
    render(<CustomerImportDialog {...props()} />);
    await confirmImport();
    await screen.findByText("3 clientes criados.");

    expect(screen.queryByRole("button", { name: DOWNLOAD })).toBeNull();
  });

  it("fechado depois do resultado, reabre no passo do arquivo", async () => {
    const view = render(<CustomerImportDialog {...props()} />);
    await confirmImport();
    await screen.findByText("3 clientes criados.");
    view.rerender(<CustomerImportDialog {...props({ open: false })} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    view.rerender(<CustomerImportDialog {...props()} />);

    expect(await screen.findByText("Passo 1 de 4 · Arquivo")).toBeTruthy();
    expect(screen.queryByText("3 clientes criados.")).toBeNull();
  });
});
