// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  customers: vi.fn(),
  lastUser: { current: undefined as string | undefined },
  local: { current: null as unknown },
  pending: vi.fn(),
  session: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { list: api.customers } },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => api.lastUser.current,
    read: api.session,
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none",
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => api.local.current,
}));
vi.mock("../offline/customer-create", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../offline/customer-create")>()),
  pendingCustomers: api.pending,
}));

import { navigateInApp, useAddress } from "../app-shell/address";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { clearSessionCaches } from "../offline/runtime/leave-browser";
import { endSessionHere } from "../offline/runtime/session-ended";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const OTHER_ORGANIZATION = {
  ...ORGANIZATION,
  id: "0199c2d0-0000-7000-8000-00000000a002",
  name: "Outra loja",
};
const SEARCH = "1190000";
const SEARCH_LABEL = "Buscar cliente";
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

const signedInAs = (id: string) => ({
  body: { user: { email: "a@b.c", id } },
  status: 200,
});

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/customers" ? <CustomersPage /> : <p>Outra tela</p>;
}

const app = (organization = ORGANIZATION) =>
  render(
    <StaticOrganizationProvider organization={organization}>
      <Routes />
    </StaticOrganizationProvider>
  );

const search = () =>
  screen.getByRole("searchbox", { name: SEARCH_LABEL }) as HTMLInputElement;
const segment = (name: "Ativos" | "Arquivados") =>
  screen.getByRole("tab", { name });
const pressed = (name: "Ativos" | "Arquivados") =>
  segment(name).getAttribute("aria-selected");
const listedStatus = () => api.customers.mock.calls.at(-1)?.[0].status;

/** Arquivados, a search typed and the list scrolled: what the person leaves behind. */
async function chooseAndScroll() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
  await screen.findByText("Bia");
  await user.type(search(), SEARCH);
  window.scrollTo(0, SCROLLED);
  return user;
}

async function viewPurchases(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Mais ações para Bia" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Ver compras" })
  );
  await screen.findByText("Outra tela");
}

async function goBack() {
  window.history.back();
  await screen.findByRole("heading", { name: "Clientes" });
}

async function expectRestored() {
  await waitFor(() => expect(search().value).toBe(SEARCH));
  expect(pressed("Arquivados")).toBe("true");
  expect(listedStatus()).toBe("archived");
  await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
}

async function expectClean() {
  await waitFor(() => expect(search().value).toBe(""));
  expect(pressed("Ativos")).toBe("true");
  expect(listedStatus()).toBe("active");
  expect(window.scrollY).toBe(0);
}

const storedText = () => JSON.stringify({ ...window.sessionStorage });

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/customers");
  window.scrollTo(0, 0);
  api.local.current = null;
  api.customers.mockReset().mockResolvedValue({ customers: [bia] });
  api.pending.mockReset().mockResolvedValue([]);
  api.lastUser.current = "user-a";
  api.session.mockReset().mockResolvedValue(signedInAs("user-a"));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Clientes: voltar traz a lista como estava", () => {
  it('"Ver compras" e voltar: a mesma busca, o mesmo segmentado e a mesma posição', async () => {
    app();
    await viewPurchases(await chooseAndScroll());
    expect(window.scrollY).toBe(0);

    await goBack();

    await expectRestored();
  });

  it("o texto da busca não vai para o endereço nem para a entrada do navegador", async () => {
    app();
    await viewPurchases(await chooseAndScroll());
    expect(window.location.href).not.toContain(SEARCH);
    expect(JSON.stringify(window.history.state)).not.toContain(SEARCH);

    await goBack();
    await expectRestored();

    expect(window.location.pathname).toBe("/customers");
    expect(window.location.search + window.location.hash).toBe("");
    expect(JSON.stringify(window.history.state)).not.toContain(SEARCH);
  });

  it("vale uma vez: restaurada a lista, nada do que foi guardado fica", async () => {
    app();
    await viewPurchases(await chooseAndScroll());
    await goBack();
    await expectRestored();

    expect(storedText()).not.toContain(SEARCH);
    cleanup();
    window.scrollTo(0, 0);
    app();
    await screen.findByRole("heading", { name: "Clientes" });
    await expectClean();
  });

  it("abrir Clientes de novo por um link (entrada nova) abre limpa", async () => {
    app();
    await viewPurchases(await chooseAndScroll());

    navigateInApp("/customers");
    await screen.findByRole("heading", { name: "Clientes" });

    await expectClean();
  });

  it("sem sair pela lista, montar de novo abre limpa", async () => {
    app();
    await chooseAndScroll();
    cleanup();
    window.scrollTo(0, 0);
    app();
    await screen.findByRole("heading", { name: "Clientes" });

    await expectClean();
  });

  it("cliente que saiu da lista entretanto: a busca volta e mostra o vazio de hoje", async () => {
    app();
    await viewPurchases(await chooseAndScroll());
    api.customers.mockResolvedValue({ customers: [] });

    await goBack();

    await waitFor(() => expect(search().value).toBe(SEARCH));
    expect(pressed("Arquivados")).toBe("true");
    expect(screen.queryByText("Bia")).toBeNull();
  });

  it.each([
    ["sair da conta", clearSessionCaches],
    ["sessão vencida", endSessionHere],
  ])("%s apaga o texto e não restaura nada", async (_name, leave) => {
    app();
    await viewPurchases(await chooseAndScroll());
    expect(storedText()).toContain(SEARCH);

    leave();
    expect(storedText()).not.toContain(SEARCH);
    await goBack();

    await expectClean();
  });

  it("sessão vencida com a lista ainda na tela: sair por ela não guarda o texto de novo", async () => {
    app();
    const user = await chooseAndScroll();
    endSessionHere();
    // the lookup of the tab is forgotten with the session
    api.lastUser.current = undefined;

    await viewPurchases(user);

    expect(storedText()).not.toContain(SEARCH);
  });

  it("em outra loja, nada é restaurado", async () => {
    const view = app();
    await viewPurchases(await chooseAndScroll());
    view.unmount();
    app(OTHER_ORGANIZATION);
    await screen.findByText("Outra tela");

    await goBack();

    await expectClean();
  });

  it.each([
    ["outra pessoa entrou", signedInAs("user-b")],
    ["não há mais sessão", { body: null, status: 200 }],
    ["o servidor recusa a sessão", { body: undefined, status: 401 }],
  ])("%s: nada é restaurado e o texto some", async (_name, answer) => {
    app();
    await viewPurchases(await chooseAndScroll());
    api.session.mockResolvedValue(answer);

    await goBack();

    await expectClean();
    expect(storedText()).not.toContain(SEARCH);
  });

  it("sem conexão para perguntar quem é, a mesma pessoa recebe a lista como estava", async () => {
    app();
    await viewPurchases(await chooseAndScroll());
    api.session.mockRejectedValue(new TypeError("Failed to fetch"));

    await goBack();

    await expectRestored();
  });

  it('"Resolver em Pendências" também guarda (a página é carregada de novo na volta)', async () => {
    withRejectedRow();
    app();
    await chooseAndScroll();
    clickAttentionLink({});
    // the full load of Pendências and the step back: the same entry, with a new tree
    cleanup();
    window.scrollTo(0, 0);
    app();
    await screen.findByRole("heading", { name: "Clientes" });

    await waitFor(() => expect(search().value).toBe(SEARCH));
    expect(pressed("Arquivados")).toBe("true");
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });

  it('"Resolver em Pendências" numa aba nova não guarda nada', async () => {
    withRejectedRow();
    app();
    await chooseAndScroll();
    clickAttentionLink({ ctrlKey: true });

    expect(storedText()).not.toContain(SEARCH);
    expect(window.history.state).toBeNull();
  });
});

function withRejectedRow() {
  api.local.current = {
    dataVersion: 1,
    online: true,
    stores: {
      outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
      writer: { rows: () => Promise.resolve([toLocalCustomerRow(bia)]) },
    },
  };
  api.pending.mockResolvedValue([
    {
      code: "CONFLICT",
      commandId: "c1",
      customerId: bia.id,
      state: "rejected",
    },
  ]);
}

/** The click is let through React and then stopped: the environment would try to load the other page. */
function clickAttentionLink(keys: { ctrlKey?: boolean }) {
  const stop = (event: Event) => event.preventDefault();
  window.addEventListener("click", stop);
  fireEvent.click(
    screen.getByRole("link", { name: "Resolver em Pendências" }),
    keys
  );
  window.removeEventListener("click", stop);
}
