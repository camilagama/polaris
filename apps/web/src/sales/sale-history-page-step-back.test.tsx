// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { clearListReturns } from "../lib/list-return-storage";
import { rememberCustomerPurchases } from "./history-return";
import { SaleHistoryPage } from "./sale-history-page";

const api = vi.hoisted(() => ({
  lastUser: { current: undefined as string | undefined },
  list: vi.fn(),
  session: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => api.lastUser.current,
    read: api.session,
  },
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: (input: unknown) => api.list(input) } },
}));
// the list animates its rows out on a filter change, and happy-dom cancels that with an unhandled error
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none",
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const STORE = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const OTHER_STORE = { ...STORE, id: "0199c2d0-0000-7000-8000-00000000a002" };
const CUSTOMER = {
  id: "00000000-0000-4000-8000-000000000080",
  name: "Maria",
};
const SALE: SaleListEntryReadModel = {
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: CUSTOMER.id,
  customerName: CUSTOMER.name,
  hasReturns: false,
  id: "00000000-0000-4000-8000-000000000001",
  itemCount: 1,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
};
const CUSTOMER_PILL = { name: "Tirar o filtro Cliente" };

const signedInAs = (id: string) => ({
  body: { user: { email: "a@b.c", id } },
  status: 200,
});

const scrollTo = vi.fn();
const scrollYBefore = Object.getOwnPropertyDescriptor(window, "scrollY");

function show(store = STORE) {
  return render(
    <StaticOrganizationProvider organization={store}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
}

async function theRow() {
  // the customer is named in the pill too: only the one inside the row's link counts
  const row = await screen.findByText(CUSTOMER.name, { selector: "a span" });
  return row.closest("a") as HTMLAnchorElement;
}

/** The link would load another page: the test only needs what the click keeps. */
function touch(link: HTMLAnchorElement) {
  // on the document, so it runs after the page's handler, which ignores a click already cancelled
  document.addEventListener("click", (event) => event.preventDefault(), {
    once: true,
  });
  fireEvent.click(link);
}

/** "Ver compras" opens the list with a customer's filter, scrolled to 420, and a sale of it is opened. */
async function openedASale() {
  rememberCustomerPurchases(sessionStorage, STORE.id, CUSTOMER);
  const view = show();
  const row = await theRow();
  Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
  touch(row);
  // without something kept, a clean list on the way back would prove nothing
  expect(window.history.state).toHaveProperty("polarisListReturn");
  view.unmount();
  scrollTo.mockClear();
  api.list.mockClear();
}

async function expectClean() {
  await theRow();
  expect(screen.queryByRole("button", CUSTOMER_PILL)).toBeNull();
  expect(api.list.mock.lastCall?.[0]).not.toHaveProperty("customerId");
  await act(async () => undefined);
  expect(scrollTo).not.toHaveBeenCalled();
}

beforeEach(() => {
  sessionStorage.clear();
  window.history.pushState(null, "", "/sales/history");
  api.lastUser.current = "user-a";
  api.session.mockReset().mockResolvedValue(signedInAs("user-a"));
  api.list.mockReset().mockResolvedValue({ hasMore: false, sales: [SALE] });
  scrollTo.mockReset();
  vi.spyOn(window, "scrollTo").mockImplementation(scrollTo);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (scrollYBefore) {
    Object.defineProperty(window, "scrollY", scrollYBefore);
  }
});

describe("o voltar do navegador de uma venda para o Histórico", () => {
  it("devolve o filtro e a posição, sem cliente no endereço nem no estado da entrada", async () => {
    await openedASale();
    expect(window.location.href).not.toContain(CUSTOMER.name);
    expect(window.location.href).not.toContain(CUSTOMER.id);
    expect(JSON.stringify(window.history.state)).not.toContain(CUSTOMER.name);
    expect(JSON.stringify(window.history.state)).not.toContain(CUSTOMER.id);

    show();
    await theRow();

    expect(screen.getByRole("button", CUSTOMER_PILL)).toBeTruthy();
    expect(api.list.mock.lastCall?.[0]).toMatchObject({
      customerId: CUSTOMER.id,
    });
    await waitFor(() => expect(scrollTo.mock.calls).toEqual([[{ top: 420 }]]));
  });

  it("vale uma volta: a abertura seguinte da mesma entrada é limpa", async () => {
    await openedASale();
    const back = show();
    await theRow();
    back.unmount();
    scrollTo.mockClear();

    show();

    await expectClean();
  });

  it("não devolve nada em outra loja", async () => {
    await openedASale();

    show(OTHER_STORE);

    await expectClean();
  });

  it("não devolve nada a outra pessoa", async () => {
    await openedASale();
    api.session.mockResolvedValue(signedInAs("user-b"));

    show();

    await expectClean();
  });

  it("não devolve nada com a sessão acabada, e apaga o guardado", async () => {
    await openedASale();
    api.session.mockResolvedValue({ body: null, status: 200 });

    show();

    await expectClean();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(CUSTOMER.id);
  });

  // the last one: the module keeps that the session of this page was erased
  it("não devolve nada depois do que o Sair apaga", async () => {
    await openedASale();
    clearListReturns(sessionStorage);

    show();

    await expectClean();
  });
});
