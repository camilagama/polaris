// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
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
const api = vi.hoisted(() => ({
  anonymizeForPrivacy: vi.fn(),
  list: vi.fn(),
}));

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
const ANONYMIZED = "Cliente anonimizado. As vendas dele continuam.";
const CONFIRM = "Confirmar a anonimização de Ana";

const ana = {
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
const anonymizedAna = {
  ...ana,
  anonymizedAt: "2026-10-14T12:00:00.000Z",
  name: "Cliente anonimizado",
  phone: null,
  version: 2,
};

async function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: ana.organizationId,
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
const focused = () => document.activeElement as HTMLElement;

/** Lets the effects and the timers of the dialog, of the menu and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function answer(download: "arrive" | "fail") {
  await act(async () => {
    chunk[download]();
    await chunk.waiting.catch(() => undefined);
  });
  await settle();
}

/** The confirmation already open, "Importar planilha" tapped, and then the anonymization confirmed. */
async function confirmOverDownload() {
  const user = await renderPage();
  await user.click(screen.getByRole("button", { name: "Mais ações para Ana" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Anonimizar…" })
  );
  const confirmation = await screen.findByRole("group", { name: CONFIRM });
  await user.click(importButton());
  expect(busy()).toBe("true");
  await user.click(
    within(confirmation).getByRole("button", {
      name: "Anonimizar definitivamente",
    })
  );
  await settle();
  return user;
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
  api.list.mockReset().mockResolvedValue({ customers: [ana] });
  api.anonymizeForPrivacy.mockReset().mockImplementation(() => {
    api.list.mockResolvedValue({ customers: [anonymizedAna] });
    return Promise.resolve({ customer: anonymizedAna });
  });
});

afterEach(cleanup);

describe("Clientes: confirmar a anonimização desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it("o aviso fica à vista e nada abre por cima quando o código chega", async () => {
    await confirmOverDownload();
    expect(busy()).toBeNull();
    await waitFor(() => expect(focused().textContent).toMatch(ANONYMIZED));
    const kept = focused();
    expect(kept).not.toBe(document.body);

    await answer("arrive");

    expect(importDialog()).toBeNull();
    expect(screen.getByText(ANONYMIZED)).toBeTruthy();
    expect(focused()).toBe(kept);
  });

  it("a falha do download depois não é avisada", async () => {
    await confirmOverDownload();

    await answer("fail");

    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(screen.getByText(ANONYMIZED)).toBeTruthy();
  });

  it("o toque seguinte abre a importação, sem um segundo pedido do código", async () => {
    const user = await confirmOverDownload();
    expect(busy()).toBeNull();

    await user.click(importButton());
    expect(busy()).toBe("true");
    await answer("arrive");

    expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
    expect(chunk.loads).toBe(1);
  });
});
