// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

/** The download of the import's code, held until the test lets it arrive or fail. */
const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  fail: (): void => undefined,
  loads: 0,
  waiting: Promise.resolve(),
}));
const api = vi.hoisted(() => ({ archive: vi.fn(), list: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { archive: api.archive, list: api.list } },
}));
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
      load: Parameters<typeof real.useLazyDialog<Props>>[0],
      onLoadFailed: () => void
    ) =>
      real.useLazyDialog<Props>(async () => {
        chunk.loads += 1;
        await chunk.waiting;
        return await load();
      }, onLoadFailed),
  };
});

const IMPORT = "Importar planilha";
const LOAD_FAILED = /Não foi possível abrir a importação/;
const ARCHIVED_NOTICE = /“Ana” arquivado/;
const CONFIRM = "Confirmar a anonimização de Ana";

const customer = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-00000000c001",
  lastPurchaseAt: null,
  name: "Ana",
  notes: null,
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};
const archived = {
  ...customer,
  archivedAt: "2026-10-14T12:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000c002",
  name: "Bia",
  status: "archived",
};

type User = ReturnType<typeof userEvent.setup>;

async function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: customer.organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Ana" });
  return userEvent.setup();
}

// `hidden`: an open dialog takes the page out of the accessibility tree
const importButton = () =>
  screen.getByRole("button", { hidden: true, name: IMPORT });
const busy = () => importButton().getAttribute("aria-busy");
const importDialog = () => screen.queryByRole("dialog", { name: IMPORT });
const tab = (name: string) => screen.getByRole("tab", { hidden: true, name });

/** Lets the effects and the timers of the dialog and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function answer(download: "arrive" | "fail") {
  await act(async () => {
    chunk[download]();
    await chunk.waiting.catch(() => undefined);
  });
  await settle();
}

async function rowAction(user: User, item: string) {
  await user.click(screen.getByRole("button", { name: "Mais ações para Ana" }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/** The two ways out of the import while it downloads, each left with the focus where the person is. */
const LEAVES: [string, (user: User) => Promise<void>, () => HTMLElement][] = [
  [
    "Arquivados",
    async (user) => {
      await user.click(tab("Arquivados"));
      await screen.findByRole("button", { name: "Mais ações para Bia" });
    },
    () => tab("Arquivados"),
  ],
  [
    "Anonimizar",
    async (user) => {
      await rowAction(user, "Anonimizar…");
      await screen.findByRole("group", { name: CONFIRM });
    },
    () => screen.getByRole("group", { name: CONFIRM }),
  ],
];

/** Back to where "Importar planilha" is on screen and can be tapped. */
async function comeBack(user: User, from: string) {
  if (from === "Arquivados") {
    await user.click(tab("Ativos"));
    await screen.findByRole("button", { name: "Mais ações para Ana" });
  }
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

// the first import of the dialog runs its whole module graph: before the tests, so their waits measure the screen
beforeAll(async () => {
  await import("./customer-import/customer-import-dialog");
}, 60_000);

beforeEach(() => {
  chunk.loads = 0;
  chunk.waiting = new Promise<void>((resolve, reject) => {
    chunk.arrive = resolve;
    chunk.fail = () => reject(new TypeError("chunk did not load"));
  });
  window.history.replaceState(null, "", "/customers");
  window.sessionStorage.clear();
  api.list.mockReset().mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      customers: status === "archived" ? [archived] : [customer],
    })
  );
  api.archive.mockReset().mockResolvedValue({
    changed: true,
    customer: { ...customer, status: "archived", version: 2 },
  });
});

afterEach(cleanup);

describe("Clientes: ir fazer outra coisa desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it.each(LEAVES)(
    "%s: nada abre quando o código chega, e o foco não se move",
    async (_name, leave, place) => {
      const user = await renderPage();
      await user.click(importButton());
      expect(busy()).toBe("true");

      await leave(user);
      await settle();
      const kept = document.activeElement;
      expect(kept).toBe(place());

      await answer("arrive");

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(kept);
    }
  );

  it.each(LEAVES)(
    "%s: o botão volta ao normal na hora, e o toque abre sem um segundo pedido",
    async (name, leave) => {
      const user = await renderPage();
      await user.click(importButton());
      await leave(user);
      await comeBack(user, name);
      expect(busy()).toBeNull();

      await user.click(importButton());
      await answer("arrive");

      expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
      expect(chunk.loads).toBe(1);
    }
  );

  it.each(LEAVES)(
    "%s: a falha depois da desistência não avisa nem move o foco",
    async (_name, leave) => {
      const user = await renderPage();
      await user.click(importButton());
      await leave(user);
      await settle();
      const kept = document.activeElement;

      await answer("fail");

      expect(screen.queryByText(LOAD_FAILED)).toBeNull();
      expect(document.activeElement).toBe(kept);
    }
  );
});

describe("Clientes: arquivar pela linha desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it("arquivar pela linha desiste: nada abre quando o código chega", async () => {
    const user = await renderPage();
    await user.click(importButton());
    expect(busy()).toBe("true");

    const reads = api.list.mock.calls.length;
    await rowAction(user, "Arquivar");
    await screen.findByText(ARCHIVED_NOTICE);
    expect(api.list.mock.calls.length).toBeGreaterThan(reads);
    expect(busy()).toBeNull();
    await answer("arrive");

    expect(importDialog()).toBeNull();
  });
});

describe("Clientes: o que não desiste da importação", {
  timeout: 30_000,
}, () => {
  it.each<[string, (user: User) => Promise<void>]>([
    [
      "buscar por texto",
      async (user) => {
        await user.type(screen.getByRole("searchbox"), "An");
      },
    ],
  ])("%s: ela abre quando o código chega", async (_name, act_) => {
    const user = await renderPage();
    await user.click(importButton());

    await act_(user);
    expect(busy()).toBe("true");
    await answer("arrive");

    expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
  });

  it("a importação já aberta não fecha se a lista vai aos arquivados", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await answer("arrive");
    await screen.findByRole("dialog", { name: IMPORT });

    // the modal keeps the person off the tab: the event goes straight to it
    fireEvent.click(tab("Arquivados"));
    await settle();

    expect(tab("Arquivados").getAttribute("aria-selected")).toBe("true");
    expect(importDialog()).toBeTruthy();
  });
});
