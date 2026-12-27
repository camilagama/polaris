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

const api = vi.hoisted(() => ({
  customers: vi.fn(),
  session: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { list: api.customers } },
}));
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
  useMotionLevel: () => "none",
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

import { useAddress } from "../app-shell/address";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SEARCH = "1190000";
const SCROLLED = 480;

const bia: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: "2026-10-14T12:00:00.000Z",
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000072",
  lastPurchaseOn: "2026-10-14",
  name: "Bia",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000002",
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/customers" ? <CustomersPage /> : <p>Tela {pathname}</p>;
}

const search = () =>
  screen.getByRole("searchbox", { name: "Buscar cliente" }) as HTMLInputElement;

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/");
  window.history.pushState(null, "", "/customers");
  window.scrollTo(0, 0);
  api.customers.mockReset().mockResolvedValue({ customers: [bia] });
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(cleanup);

describe("Clientes: avançar traz a lista como estava", () => {
  it('"Ver compras", voltar duas telas e avançar: a mesma busca, o mesmo segmentado e a mesma posição', async () => {
    const user = userEvent.setup();
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <Routes />
      </StaticOrganizationProvider>
    );
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await screen.findByText("Bia");
    await user.type(search(), SEARCH);
    window.scrollTo(0, SCROLLED);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Bia" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Ver compras" })
    );
    await screen.findByText("Tela /sales/history");

    // past the list, to the screen before it, so the list is reached only by going forward
    api.customers.mockClear();
    window.history.go(-2);
    await screen.findByText("Tela /");
    window.history.forward();
    await screen.findByRole("heading", { name: "Clientes" });

    await waitFor(() => expect(search().value).toBe(SEARCH));
    expect(
      screen
        .getByRole("tab", { name: "Arquivados" })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(api.customers.mock.calls.at(-1)?.[0].status).toBe("archived");
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });
});
