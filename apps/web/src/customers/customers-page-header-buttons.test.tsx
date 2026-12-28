// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentType, createRef } from "react";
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

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const chunk = vi.hoisted(() => ({ fails: false }));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
  useConnectionReturn: () => true,
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("@/ui/use-lazy-dialog", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/ui/use-lazy-dialog")>();
  return {
    useLazyDialog: <Props,>(
      load: () => Promise<ComponentType<Props>>,
      onFailed: () => void
    ) =>
      real.useLazyDialog(
        () =>
          chunk.fails
            ? Promise.reject(new TypeError("chunk did not load"))
            : load(),
        onFailed
      ),
  };
});

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const IMPORT = "Importar planilha";
const PHONE_LABEL = /^Telefone/;
const noop = () => undefined;
/** The `xl` height (at least) and padding on a phone, the common ones back from 760 px, the whole line under the title. */
const CREATE_BUTTON = [
  "h-auto",
  "min-h-ctl-xl",
  "whitespace-normal",
  "min-[47.5rem]:whitespace-nowrap",
  "min-[47.5rem]:min-h-0",
  "px-4",
  "min-[47.5rem]:h-ctl-md",
  "min-[47.5rem]:px-3",
  "min-[47.5rem]:has-data-[icon=inline-start]:pl-2.5",
  "w-full",
  "min-[47.5rem]:w-auto",
];

// The first import of the real dialog transforms and runs its whole module graph, which takes about as long as the whole wait for the dialog: it happens before the test, so that wait measures the screen.
beforeAll(async () => {
  await vi.importActual("./customer-import/customer-import-dialog");
}, 60_000);

beforeEach(() => {
  chunk.fails = false;
  window.history.replaceState(null, "", "/customers");
  window.sessionStorage.clear();
  api.list.mockReset().mockResolvedValue({ customers: [] });
  api.create.mockReset().mockResolvedValue({ customer: {} });
  api.findPossibleDuplicates.mockReset().mockResolvedValue({ matches: [] });
});

afterEach(cleanup);

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const importButton = () => screen.findByRole("button", { name: IMPORT });
const dialogOfImport = () => screen.findByRole("dialog", { name: IMPORT });

async function closeDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    within(await dialogOfImport()).getByRole("button", { name: "Fechar" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

function header(loading: boolean, onImport: () => void) {
  return (
    <CustomersHeader
      importButton={{
        importButtonRef: createRef<HTMLButtonElement>(),
        isOffline: false,
        loading,
        onImport,
      }}
      newButton={{ disabled: false, onClick: noop, ref: createRef() }}
    />
  );
}

describe("o botão enquanto o diálogo carrega", () => {
  it("não pede a importação outra vez", async () => {
    const onImport = vi.fn();
    render(header(true, onImport));

    await userEvent.click(screen.getByRole("button", { name: IMPORT }));

    expect(onImport).not.toHaveBeenCalled();
  });

  it("troca o ícone, para quem vê saber que está trabalhando", () => {
    const view = render(header(false, noop));
    const icon = () =>
      screen.getByRole("button", { name: IMPORT }).querySelector("svg")
        ?.innerHTML;
    const idle = icon();

    expect(idle).toBeTruthy();

    view.rerender(header(true, noop));

    expect(icon()).toBeTruthy();
    expect(icon()).not.toBe(idle);
  });
});

describe("Clientes: abrir e fechar a importação", () => {
  it("o diálogo que não carrega diz o que fazer, no aviso com o foco", async () => {
    chunk.fails = true;
    const user = renderPage();

    await user.click(await importButton());

    const message = await screen.findByText(
      "Não foi possível abrir a importação. Recarregue a página e tente novamente."
    );
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(message)).toBe(true);
    });
  });

  it("fechar sem cancelar guarda o arquivo escolhido para a próxima abertura", async () => {
    const user = renderPage();
    await user.click(await importButton());
    await dialogOfImport();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    await user.upload(
      input as HTMLInputElement,
      new File(["nome,telefone\nAna,11900000001"], "clientes-da-ana.csv", {
        type: "text/csv",
      })
    );
    expect((await dialogOfImport()).textContent).toContain(
      "clientes-da-ana.csv"
    );
    await closeDialog(user);

    await user.click(await importButton());

    expect((await dialogOfImport()).textContent).toContain(
      "clientes-da-ana.csv"
    );
  });

  it("fechar leva o foco a Importar planilha, mesmo onde o clique não foca o botão", async () => {
    const user = renderPage();
    const button = await importButton();
    // as Safari does: a click on a button does not move the focus to it
    fireEvent.click(button);
    await closeDialog(user);

    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe("Clientes: o formulário aberto pelo aviso", () => {
  it("cancelar o Cadastrar outro leva o foco a Novo cliente, mesmo onde o clique não foca o botão", async () => {
    // a search only finds nothing on a list that has someone
    api.list.mockResolvedValue({
      customers: [
        {
          anonymizedAt: null,
          archivedAt: null,
          createdAt: "2026-01-05T12:00:00.000Z",
          email: null,
          id: "0199c2d0-0000-7000-8000-000000000071",
          name: "Ana Lima",
          notes: null,
          organizationId: ORGANIZATION.id,
          phone: "11900000001",
          status: "active",
          updatedAt: "2026-10-14T12:00:00.000Z",
          version: 1,
        },
      ],
    });
    const user = renderPage();
    await user.type(
      await screen.findByRole("searchbox", { name: "Buscar cliente" }),
      "Bia"
    );
    await user.click(
      await screen.findByRole("button", { name: "Cadastrar cliente" })
    );
    await screen.findByRole("dialog");
    await user.type(screen.getByLabelText(PHONE_LABEL), "11900000002");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cadastrar cliente",
      })
    );
    const again = await screen.findByRole("button", {
      name: "Cadastrar outro",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // as Safari does: the notice keeps the focus, and its button is gone once the form opens
    fireEvent.click(again);

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Cancelar",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Novo cliente" })
      )
    );
  });
});

describe("Novo cliente na linha do título", () => {
  it("é xl no celular e volta à altura e ao respiro comuns a partir de 760 px", () => {
    render(header(false, noop));

    const classes = screen
      .getByRole("button", { name: "Novo cliente" })
      .className.split(" ");

    expect(classes).toEqual(expect.arrayContaining(CREATE_BUTTON));
  });
});
