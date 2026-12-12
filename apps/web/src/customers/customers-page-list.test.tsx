// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      list: (input: unknown, options: unknown) => list(input, options),
    },
  },
}));

const isCurrentOfReads = vi.hoisted(() => [] as Array<() => boolean>);

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (
    read: (signal: AbortSignal) => Promise<unknown>,
    options: { isCurrent: () => boolean }
  ) => {
    isCurrentOfReads.push(options.isCurrent);
    return read(new AbortController().signal);
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { withoutRetryAsk } from "../lib/retry-notice";
import { customerErrorMessage } from "./customers-model";
import { CustomersPage } from "./customers-page";

const organizationId = "org_1";
const NOW = new Date("2026-11-15T15:00:00.000Z");
const ANA_ROW = "Editar Ana Lima";
const BRUNO_ROW = "Editar Bruno Souza";
const CARLA_ROW = "Editar Carla Dias";
const NEW_BUTTON = "Novo cliente";
const NO_CUSTOMERS = "Nenhum cliente ainda.";
const NO_ARCHIVED = "Nenhum cliente arquivado.";
const RETRY = "Tentar novamente";
const LOADING = "Carregando…";

type User = ReturnType<typeof userEvent.setup>;

function customer(
  index: number,
  name: string,
  status: "active" | "archived" = "active"
): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: status === "archived" ? "2026-11-01T12:00:00.000Z" : null,
    createdAt: "2026-10-01T12:00:00.000Z",
    email: null,
    id: `c000000${index}-0000-4000-8000-000000000000`,
    lastPurchaseOn: null,
    name,
    notes: null,
    organizationId,
    phone: `1190000000${index}`,
    status,
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
  };
}

const ana = customer(1, "Ana Lima");
const bruno = customer(2, "Bruno Souza");
const carla = customer(3, "Carla Dias", "archived");

function answer(status: string) {
  return Promise.resolve({
    customers: status === "archived" ? [carla] : [ana, bruno],
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function failure(code: string, reason: string, status: number) {
  return Object.assign(new Error(reason), { code, data: { reason }, status });
}

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

const inputsRead = () => list.mock.calls.map(([input]) => input);
const row = (name: string) => screen.queryByRole("button", { name });
const newButton = () => screen.queryByRole("button", { name: NEW_BUTTON });

async function openTab(user: User, name: string) {
  await user.click(screen.getByRole("tab", { name }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  list.mockReset();
  isCurrentOfReads.length = 0;
  list.mockImplementation((input: { status: string }) => answer(input.status));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("CustomersPage: reading the list", () => {
  it("reads the active customers once and shows each one with its phone, the count and the button to add one", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: ANA_ROW })).toBeTruthy();
    expect(row(BRUNO_ROW)).toBeTruthy();
    expect(screen.getByText("(11) 90000-0001")).toBeTruthy();
    expect(screen.getByText("(11) 90000-0002")).toBeTruthy();
    expect(screen.getByText("Clientes cadastrados")).toBeTruthy();
    expect(screen.getByText("2 clientes")).toBeTruthy();
    expect(newButton()).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
    expect(inputsRead()).toEqual([{ organizationId, status: "active" }]);
    expect(list.mock.calls[0]?.[1]).toEqual({
      signal: expect.any(AbortSignal),
    });
  });

  it("says '1 cliente' for a single customer", async () => {
    list.mockImplementation(() => Promise.resolve({ customers: [ana] }));
    renderPage();

    await screen.findByRole("button", { name: ANA_ROW });
    expect(screen.getByText("1 cliente")).toBeTruthy();
  });
});

describe("CustomersPage: searching", () => {
  it("filters the rows already read, counts them against the total and goes back when the field is cleared, without reading again", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("button", { name: ANA_ROW });

    const field = screen.getByRole("searchbox", { name: "Buscar cliente" });
    await user.type(field, "ana");

    expect(row(ANA_ROW)).toBeTruthy();
    expect(row(BRUNO_ROW)).toBeNull();
    expect(screen.getByText("1 de 2 clientes")).toBeTruthy();

    await user.clear(field);
    await user.type(field, "zzz");

    expect(row(ANA_ROW)).toBeNull();
    expect(row(BRUNO_ROW)).toBeNull();
    expect(screen.getByText("Nenhum cliente com “zzz”.")).toBeTruthy();

    await user.clear(field);

    expect(row(ANA_ROW)).toBeTruthy();
    expect(row(BRUNO_ROW)).toBeTruthy();
    expect(screen.getByText("2 clientes")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe("CustomersPage: the state of the list", () => {
  it("reads the archived ones on that tab, drops the button to add, says when there are none and reads the active ones again on the way back", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("button", { name: ANA_ROW });

    await openTab(user, "Arquivados");

    expect(await screen.findByRole("button", { name: CARLA_ROW })).toBeTruthy();
    expect(row(ANA_ROW)).toBeNull();
    expect(screen.getByText("Clientes arquivados")).toBeTruthy();
    expect(screen.queryByText("Clientes cadastrados")).toBeNull();
    expect(newButton()).toBeNull();
    expect(inputsRead()).toEqual([
      { organizationId, status: "active" },
      { organizationId, status: "archived" },
    ]);

    list.mockImplementation(() => Promise.resolve({ customers: [] }));
    await openTab(user, "Ativos");
    await openTab(user, "Arquivados");
    expect(await screen.findByText(NO_ARCHIVED)).toBeTruthy();
    expect(newButton()).toBeNull();

    list.mockImplementation((input: { status: string }) =>
      answer(input.status)
    );
    await openTab(user, "Ativos");

    expect(await screen.findByRole("button", { name: ANA_ROW })).toBeTruthy();
    expect(newButton()).toBeTruthy();
    expect(inputsRead().at(-1)).toEqual({ organizationId, status: "active" });
  });

  it("says there are no customers yet when the active list is empty", async () => {
    list.mockImplementation(() => Promise.resolve({ customers: [] }));
    renderPage();

    expect(await screen.findByText(NO_CUSTOMERS)).toBeTruthy();
    expect(screen.queryByText(NO_ARCHIVED)).toBeNull();
    expect(newButton()).toBeTruthy();
  });
});

describe("CustomersPage: a list that does not load", () => {
  it("says why instead of an empty list and reads again on 'Tentar novamente'", async () => {
    const user = userEvent.setup();
    const platformCut = failure("SERVICE_UNAVAILABLE", "platform_cut", 503);
    list.mockImplementationOnce(() => Promise.reject(platformCut));
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      withoutRetryAsk(customerErrorMessage(platformCut, "load"))
    );
    expect(screen.queryByText(NO_CUSTOMERS)).toBeNull();
    expect(screen.queryByText("Clientes cadastrados")).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);

    await user.click(within(alert).getByRole("button", { name: RETRY }));

    expect(await screen.findByRole("button", { name: ANA_ROW })).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
    expect(inputsRead().at(-1)).toEqual({ organizationId, status: "active" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});

describe("CustomersPage: a slow answer that arrives after the tab changed", () => {
  it("keeps the newer list, tells the first read it is no longer wanted and leaves no skeleton", async () => {
    const user = userEvent.setup();
    const slowActive = deferred<{ customers: CustomerReadModel[] }>();
    const archived = deferred<{ customers: CustomerReadModel[] }>();
    list.mockImplementationOnce(() => slowActive.promise);
    list.mockImplementationOnce(() => archived.promise);
    renderPage();
    expect(await screen.findByText(LOADING)).toBeTruthy();

    await openTab(user, "Arquivados");
    expect(list).toHaveBeenCalledTimes(2);
    expect(isCurrentOfReads[0]?.()).toBe(false);
    expect(isCurrentOfReads[1]?.()).toBe(true);

    archived.resolve({ customers: [carla] });
    expect(await screen.findByRole("button", { name: CARLA_ROW })).toBeTruthy();

    await act(async () => {
      slowActive.resolve({ customers: [ana, bruno] });
      await slowActive.promise;
    });

    expect(row(CARLA_ROW)).toBeTruthy();
    expect(row(ANA_ROW)).toBeNull();
    expect(row(BRUNO_ROW)).toBeNull();
    expect(screen.queryByText(LOADING)).toBeNull();
    expect(newButton()).toBeNull();
  });
});
