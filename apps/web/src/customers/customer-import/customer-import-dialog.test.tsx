// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_OFFLINE_ID } from "../../catalog/product-import/import-frame";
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
const HEADER = "Nome;Telefone;E-mail;Observações";
const SIX_ROWS = [
  HEADER,
  "Ana;11911111111;;",
  "Bia;;bia@x.com;",
  "Caio;11922222222;;",
  "Duda;11900000001;;",
  "Eli;11911111111;;",
  "Fabio;;;",
].join("\n");
const STORE_CUSTOMER = { email: null, phone: "11900000001" };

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

async function chooseFile(csv: string, name = "clientes.csv") {
  const input = screen
    .getByRole("dialog")
    .querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error("file input missing");
  }
  await userEvent.upload(input, new File([csv], name, { type: "text/csv" }));
}

async function toPreview(csv: string) {
  await chooseFile(csv);
  await userEvent.click(screen.getByRole("button", { name: "Ver a prévia" }));
  await screen.findByText(LINES_IN_FILE);
}

beforeEach(() => {
  connection.online = true;
  api.create.mockReset();
  api.create.mockResolvedValue({});
  api.findPossibleDuplicates.mockReset();
  api.list.mockReset();
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      customers: status === "active" ? [STORE_CUSTOMER] : [],
    })
  );
});

afterEach(() => {
  cleanup();
});

describe("AC-CD1-10: the dialog says what it does and what it does not", () => {
  it("says it creates new customers, that it changes and deletes none that exist, and that the file is not kept", async () => {
    render(<CustomerImportDialog {...props()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Como montar a planilha" })
    );
    const text = dialogText();
    expect(text).toContain("Cria clientes novos a partir de um arquivo CSV.");
    expect(text).toContain("Não altera nem apaga os clientes que já existem.");
    expect(text).toContain("O arquivo não é guardado");
    expect(text).toContain(
      "Colunas: Nome (obrigatória), Telefone, E-mail, Observações."
    );
    expect(text).toContain("Passo 1 de 4 · Arquivo");
  });

  it("never says 'sincronizar' on any step", async () => {
    render(<CustomerImportDialog {...props()} />);
    const seen = [dialogText()];
    await toPreview(SIX_ROWS);
    seen.push(dialogText());
    await userEvent.click(
      screen.getByRole("button", { name: "Criar 3 clientes" })
    );
    await screen.findByText("3 clientes criados.");
    seen.push(dialogText());
    for (const text of seen) {
      expect(text.toLowerCase()).not.toContain("sincroniz");
    }
  });
});

describe("AC-CD1-2: preview and confirmation", () => {
  it("shows created, already there and with error before anything is written, and leaving the preview writes nothing", async () => {
    const onClose = vi.fn();
    render(<CustomerImportDialog {...props({ onClose })} />);
    await toPreview(SIX_ROWS);
    expect(dialogText()).toContain("6 linhas no arquivo");
    expect(dialogText()).toContain("3 vão ser criados");
    expect(dialogText()).toContain("1 já existe (fica como está)");
    expect(dialogText()).toContain("2 com erro (não entram)");
    expect(api.create).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByText("Passo 1 de 4 · Arquivo")).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("starts the preview on the rows with a problem, with the reasons in words and the number of the row", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(SIX_ROWS);
    const table = screen.getByRole("table", {
      name: "Linhas do arquivo: Com erro",
    });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("6"),
      expect.stringContaining("7"),
    ]);
    expect(table.textContent).toContain(
      "Linha repetida: o telefone ou o e-mail é o mesmo da linha 2."
    );
    expect(table.textContent).toContain(
      "Informe ao menos um telefone ou e-mail para o cliente."
    );
  });

  it("creates the three valid rows when confirmed, says what entered, what existed and what did not, and gives the failed rows back as a file", async () => {
    const onEntered = vi.fn();
    const onShowCustomers = vi.fn();
    render(<CustomerImportDialog {...props({ onEntered, onShowCustomers })} />);
    await toPreview(SIX_ROWS);
    await userEvent.click(
      screen.getByRole("button", { name: "Criar 3 clientes" })
    );
    await screen.findByText("3 clientes criados.");
    expect(api.create).toHaveBeenCalledTimes(3);
    expect(api.create.mock.calls.map((call) => call[0].name)).toEqual([
      "Ana",
      "Bia",
      "Caio",
    ]);
    expect(onEntered).toHaveBeenCalled();
    const result = dialogText();
    expect(result).toContain("2 linhas não entraram.");
    expect(result).toContain("1 já estava na loja e ficou como estava.");
    expect(
      screen.getByRole("button", {
        name: "Baixar as 2 linhas que falharam (CSV)",
      })
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: "Ver os clientes" })
    );
    expect(onShowCustomers).toHaveBeenCalledWith(3);
  });
});

describe("AC-CD1-3: repeating the file creates nobody twice", () => {
  it("a second import of the same file says there is nothing to create and sends nothing", async () => {
    api.list.mockImplementation(({ status }: { status: string }) =>
      Promise.resolve({
        customers:
          status === "active"
            ? [
                STORE_CUSTOMER,
                { email: null, phone: "11911111111" },
                { email: "bia@x.com", phone: null },
                { email: null, phone: "11922222222" },
              ]
            : [],
      })
    );
    render(<CustomerImportDialog {...props()} />);
    await toPreview(SIX_ROWS);
    expect(dialogText()).toContain("0 vão ser criados");
    expect(dialogText()).toContain("4 já existem (ficam como estão)");
    const button = screen.getByRole("button", { name: "Criar 0 clientes" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(button);
    expect(api.create).not.toHaveBeenCalled();
  });
});

describe("AC-CD1-9: only online, and it says so", () => {
  it("without a connection the preview is off with the reason, and the file kept", () => {
    connection.online = false;
    render(<CustomerImportDialog {...props()} />);
    const notice = document.getElementById(IMPORT_OFFLINE_ID);
    expect(notice?.textContent).toContain("Importar precisa de conexão.");
    const button = screen.getByRole("button", { name: "Ver a prévia" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(IMPORT_OFFLINE_ID);
  });

  it("stops after the row on its way when the connection goes, says what entered, and goes on from where it stopped", async () => {
    let release: () => void = () => undefined;
    api.create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        })
    );
    const csv = [HEADER, "Ana;11911111111;;", "Bia;;bia@x.com;"].join("\n");
    const view = render(<CustomerImportDialog {...props()} />);
    await toPreview(csv);
    await userEvent.click(
      screen.getByRole("button", { name: "Criar 2 clientes" })
    );
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    connection.online = false;
    view.rerender(<CustomerImportDialog {...props()} />);
    release();
    await screen.findByText("Sem conexão. 1 cliente entrou; 1 falta.");
    expect(api.create).toHaveBeenCalledTimes(1);
    const resume = screen.getByRole("button", {
      name: "Continuar de onde parou",
    });
    expect(resume.getAttribute("aria-disabled")).toBe("true");

    connection.online = true;
    view.rerender(<CustomerImportDialog {...props()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continuar de onde parou" })
    );
    await screen.findByText("2 clientes criados.");
    expect(api.create).toHaveBeenCalledTimes(2);
  });

  it("a row the connection cut with no answer is sent again after asking the store, and exists once", async () => {
    const store = new Set<string>();
    api.create.mockImplementation((input: { phone: string }) => {
      store.add(input.phone);
      return store.size === 1 && api.create.mock.calls.length === 1
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve({});
    });
    api.findPossibleDuplicates.mockImplementation((input: { phone: string }) =>
      Promise.resolve({ matches: store.has(input.phone) ? [{}] : [] })
    );
    render(<CustomerImportDialog {...props()} />);
    await toPreview([HEADER, "Ana;11911111111;;"].join("\n"));
    await userEvent.click(
      screen.getByRole("button", { name: "Criar 1 cliente" })
    );
    await screen.findByText("1 cliente criado.");
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(1);
  });
});

describe("AC-CD1-6: hostile content is only text on the screen", () => {
  it("draws a name with HTML as the letters it is, never as an element", async () => {
    render(<CustomerImportDialog {...props()} />);
    await toPreview(
      [
        HEADER,
        '"<img src=x onerror=alert(1)>";11977776666;;',
        "=HYPERLINK(1);11955554444;;",
      ].join("\n")
    );
    expect(screen.getByRole("dialog").querySelector("img")).toBeNull();
    expect(dialogText()).toContain("<img src=x onerror=alert(1)>");
    expect(dialogText()).toContain("=HYPERLINK(1)");
    await userEvent.click(
      screen.getByRole("button", { name: "Criar 2 clientes" })
    );
    await screen.findByText("2 clientes criados.");
    expect(api.create.mock.calls.map((call) => call[0].name)).toEqual([
      "<img src=x onerror=alert(1)>",
      "=HYPERLINK(1)",
    ]);
  });
});

describe("the file step", () => {
  it("says what is wrong with the file in words and keeps the step", async () => {
    render(<CustomerImportDialog {...props()} />);
    await chooseFile("Nome completo;Telefone\nAna;1\n");
    await userEvent.click(screen.getByRole("button", { name: "Ver a prévia" }));
    expect(
      await screen.findByText('O arquivo precisa de uma coluna "Nome".')
    ).toBeTruthy();
    expect(screen.getByText("Passo 1 de 4 · Arquivo")).toBeTruthy();
    expect(api.list).not.toHaveBeenCalled();
  });

  it("does not offer 'Ver a prévia' before a file is chosen", () => {
    render(<CustomerImportDialog {...props()} />);
    expect(
      screen
        .getByRole("button", { name: "Ver a prévia" })
        .getAttribute("aria-disabled")
    ).toBe("true");
    expect(screen.getByText("Escolha um arquivo primeiro.")).toBeTruthy();
  });

  it("downloads a template with the four columns", async () => {
    const created: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          created.push(blob);
          return "blob:x";
        },
        revokeObjectURL: () => undefined,
      })
    );
    render(<CustomerImportDialog {...props()} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Baixar modelo" })
    );
    expect(created).toHaveLength(1);
    expect(await created[0]?.text()).toBe(
      "\uFEFFNome,Telefone,E-mail,Observações\r\n"
    );
    vi.unstubAllGlobals();
  });
});
