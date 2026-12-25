// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";
import { CustomersHeader } from "./customers-page-parts";

const api = vi.hoisted(() => ({ list: vi.fn() }));
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { list: api.list } },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: {
    ...(await importOriginal<typeof import("../lib/browser-connection")>())
      .browserConnection,
    isOnline: () => connection.online,
  },
  useConnectionOnline: () => connection.online,
  useConnectionReturn: () => true,
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const REASON = "Importar planilha precisa de conexão.";
const REASON_ID = "customers-import-offline-reason";
const noop = () => undefined;

function renderHeader(isOffline: boolean, onImport: () => void) {
  render(
    <CustomersHeader
      importButton={{
        importButtonRef: createRef<HTMLButtonElement>(),
        isOffline,
        onImport,
      }}
      newButton={{ disabled: false, onClick: noop, ref: createRef() }}
    />
  );
  return screen.getByRole("button", { name: "Importar planilha" });
}

// The first import of the real dialog transforms and runs its whole module graph, which takes about as long as the whole wait for the dialog: it happens before the test, so that wait measures the screen.
beforeAll(async () => {
  await vi.importActual("./customer-import/customer-import-dialog");
}, 60_000);

beforeEach(() => {
  connection.online = true;
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
});

afterEach(cleanup);

describe("Importar planilha ao lado de Novo cliente", () => {
  it("fica depois de Novo cliente na ordem de leitura, no mesmo grupo de ações do título", () => {
    renderHeader(false, noop);
    const novo = screen.getByRole("button", { name: "Novo cliente" });
    const importar = screen.getByRole("button", { name: "Importar planilha" });
    const buttons = screen
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(buttons.indexOf("Novo cliente")).toBeLessThan(
      buttons.indexOf("Importar planilha")
    );
    expect(novo.closest("[data-title-actions]")).toBe(
      importar.closest("[data-title-actions]")
    );
  });

  it("é de contorno, como o de Produtos, e Novo cliente continua o botão principal", () => {
    renderHeader(false, noop);
    expect(
      screen.getByRole("button", { name: "Importar planilha" }).className
    ).toContain("border");
    expect(
      screen.getByRole("button", { name: "Novo cliente" }).className
    ).not.toContain("border-input");
  });

  it("não aparece sem o botão de novo cliente (lista de arquivados)", () => {
    render(<CustomersHeader importButton={null} newButton={null} />);
    expect(
      screen.queryByRole("button", { name: "Importar planilha" })
    ).toBeNull();
  });
});

describe("AC-CD1-9: Importar planilha sem conexão", () => {
  it("fica desligado e diz o motivo quando o navegador está sem conexão", async () => {
    connection.online = false;
    const onImport = vi.fn();
    const button = renderHeader(false, onImport);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(REASON_ID);
    expect(screen.getByText(REASON).id).toBe(REASON_ID);
    await userEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("fica desligado e diz o motivo quando a cópia do aparelho está sem conexão", async () => {
    const onImport = vi.fn();
    const button = renderHeader(true, onImport);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(REASON).id).toBe(REASON_ID);
    await userEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
  });

  it("com conexão nos dois sinais, fica ligado, sem a frase, e o clique importa", async () => {
    const onImport = vi.fn();
    const button = renderHeader(false, onImport);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(screen.queryByText(REASON)).toBeNull();
    await userEvent.click(button);
    expect(onImport).toHaveBeenCalledTimes(1);
  });
});

describe("a tela de Clientes", () => {
  function renderPage() {
    return render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <CustomersPage />
      </StaticOrganizationProvider>
    );
  }

  it("abre o diálogo de importação só quando a pessoa pede, e só com a lista de ativos", async () => {
    renderPage();
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(
      await screen.findByRole("button", { name: "Importar planilha" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Importar planilha",
    });
    expect(dialog.textContent).toContain("Passo 1 de 4 · Arquivo");
    expect(dialog.textContent).toContain(
      "Não altera nem apaga os clientes que já existem."
    );
  });

  it("sem conexão, o clique não abre nada", async () => {
    connection.online = false;
    renderPage();
    const button = await screen.findByRole("button", {
      name: "Importar planilha",
    });
    await userEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(REASON)).toBeTruthy();
  });

  it("some da lista de arquivados", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Importar planilha" });
    await userEvent.click(screen.getByRole("tab", { name: "Arquivados" }));
    expect(
      screen.queryByRole("button", { name: "Importar planilha" })
    ).toBeNull();
  });
});
