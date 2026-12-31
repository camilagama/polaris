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
const api = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { customer: { list: api.list } },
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
const EDIT_ROW = /Editar Ana/;
const NAME_FIELD = /^Nome/;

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
  await screen.findByRole("button", { name: EDIT_ROW });
  return userEvent.setup();
}

// `hidden`: an open dialog takes the page out of the accessibility tree
const importButton = () =>
  screen.getByRole("button", { hidden: true, name: IMPORT });
const busy = () => importButton().getAttribute("aria-busy");
const dialog = () => screen.queryByRole("dialog");
const importDialog = () => screen.queryByRole("dialog", { name: IMPORT });
const focused = () => document.activeElement as HTMLInputElement;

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

async function openForm(user: User, button: string | RegExp) {
  await user.click(screen.getByRole("button", { name: button }));
  await screen.findByRole("dialog");
  await user.click(
    within(screen.getByRole("dialog")).getByRole("textbox", {
      name: NAME_FIELD,
    })
  );
}

const FORMS = [
  ["criar", "Novo cliente"],
  ["editar", EDIT_ROW],
] as const;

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
  api.list.mockReset().mockResolvedValue({ customers: [customer] });
});

afterEach(cleanup);

describe("Clientes: outra janela desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it.each(FORMS)(
    "%s: nada abre por cima quando o código chega, e o foco fica no campo",
    async (_name, button) => {
      const user = await renderPage();
      await user.click(importButton());
      expect(busy()).toBe("true");

      await openForm(user, button);
      await settle();
      const kept = focused();
      expect(screen.getByRole("dialog").contains(kept)).toBe(true);
      expect(busy()).toBeNull();

      await answer("arrive");

      expect(importDialog()).toBeNull();
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(focused()).toBe(kept);
    }
  );

  it.each(["depois de o código chegar", "com o código ainda vindo"])(
    "o toque seguinte, %s, abre sem um segundo pedido",
    async (when) => {
      const user = await renderPage();
      await user.click(importButton());
      await openForm(user, "Novo cliente");
      await user.keyboard("{Escape}");
      await waitFor(() => expect(dialog()).toBeNull());

      if (when === "depois de o código chegar") {
        await answer("arrive");
        expect(dialog()).toBeNull();
        await user.click(importButton());
      } else {
        await user.click(importButton());
        await answer("arrive");
      }

      expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
      expect(chunk.loads).toBe(1);
    }
  );

  it("a falha depois da desistência não avisa nem move o foco", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await openForm(user, "Novo cliente");
    await settle();
    const kept = focused();

    await answer("fail");

    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(focused()).toBe(kept);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).toBeNull());
    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(busy()).toBeNull();
  });

  it("um toque novo antes da falha é um pedido novo: a falha avisa", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await openForm(user, "Novo cliente");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).toBeNull());
    await user.click(importButton());

    await answer("fail");

    expect(screen.getByText(LOAD_FAILED)).toBeTruthy();
    expect(chunk.loads).toBe(1);
  });
});
