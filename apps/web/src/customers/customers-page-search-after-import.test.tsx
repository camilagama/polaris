// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerImportDialogProps } from "./customer-import/customer-import-dialog";

const api = vi.hoisted(() => ({ list: vi.fn(), session: vi.fn() }));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => "user-a",
    read: api.session,
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
// the end of an import: the rows are already on the server, and the person leaves by one of the dialog's ways out
vi.mock("./customer-import/customer-import-dialog", async () => {
  const { useCallback } = await import("react");
  return {
    CustomerImportDialog: ({
      onClose,
      onEntered,
      onShowCustomers,
      open,
    }: CustomerImportDialogProps) => {
      const show = useCallback(() => {
        onEntered();
        onShowCustomers(1);
      }, [onEntered, onShowCustomers]);
      return open ? (
        <>
          <button onClick={show} type="button">
            Ver os clientes
          </button>
          <button onClick={onClose} type="button">
            Fechar
          </button>
        </>
      ) : null;
    },
  };
});

import { useAddress } from "../app-shell/address";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const customer = (n: number, name: string): CustomerReadModel => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: `0199c2d0-0000-7000-8000-00000000007${n}`,
  lastPurchaseOn: "2026-10-14",
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: `1190000000${n}`,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const ana = customer(1, "Ana Lima");
const bruno = customer(2, "Bruno Reis");

const SCROLLED = 480;
const SEARCH = "Ana";
const KEPT_ROW = /Editar Ana Lima/;
const IMPORTED_ROW = /Editar Bruno Reis/;

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/customers" ? <CustomersPage /> : <p>Outra tela</p>;
}

const searchBox = () =>
  screen.getByRole("searchbox", { name: "Buscar cliente" }) as HTMLInputElement;

/** A search that does not find what the spreadsheet is going to create, and the dialog of the import open. */
async function searchAndOpenImport() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <Routes />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: KEPT_ROW });
  await user.type(searchBox(), SEARCH);
  await user.click(screen.getByRole("button", { name: "Importar planilha" }));
  await screen.findByRole("button", { name: "Ver os clientes" });
  api.list.mockResolvedValue({ customers: [ana, bruno] });
  return user;
}

async function showImported(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Ver os clientes" }));
  await screen.findByText("1 cliente criado pela planilha.");
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.scrollTo(0, 0);
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/customers");
  api.list.mockReset().mockResolvedValue({ customers: [ana] });
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(cleanup);

describe("Clientes: a busca não esconde o que a planilha criou", () => {
  it('"Ver os clientes" limpa a busca e mostra os novos', async () => {
    const user = await searchAndOpenImport();

    await showImported(user);

    expect(searchBox().value).toBe("");
    expect(
      await screen.findByRole("button", { name: IMPORTED_ROW })
    ).toBeTruthy();
  });

  it("fechar de outro jeito mantém a busca, e só Ver os clientes a limpa", async () => {
    const user = await searchAndOpenImport();

    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(searchBox().value).toBe(SEARCH);

    await user.click(screen.getByRole("button", { name: "Importar planilha" }));
    await showImported(user);
    expect(searchBox().value).toBe("");
  });

  it("voltar de outra tela depois disso não traz a busca antiga", async () => {
    const user = await searchAndOpenImport();
    await showImported(user);
    await screen.findByRole("button", { name: IMPORTED_ROW });

    window.scrollTo(0, SCROLLED);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Bruno Reis" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Ver compras" })
    );
    await screen.findByText("Outra tela");
    window.history.back();
    await screen.findByRole("heading", { name: "Clientes" });

    await waitFor(() =>
      expect(screen.getByRole("button", { name: IMPORTED_ROW })).toBeTruthy()
    );
    expect(searchBox().value).toBe("");
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });
});
