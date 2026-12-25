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
import { armHistoryReturn, rememberHistoryReturn } from "./history-return";
import { SaleHistoryPage } from "./sale-history-page";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { list: (input: unknown) => list(input) } },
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

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE: SaleListEntryReadModel = {
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: "00000000-0000-4000-8000-000000000080",
  customerName: "Maria",
  hasReturns: false,
  id: "00000000-0000-4000-8000-000000000001",
  itemCount: 1,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
};
const PAGE = { hasMore: false, sales: [SALE] };
const NO_FILTERS = {
  customer: "",
  from: "",
  query: "",
  status: "",
  to: "",
};
const SITUATION_PILL = { name: "Tirar o filtro Situação" };

const CUSTOMER_PILL = { name: "Tirar o filtro Cliente" };

const scrollTo = vi.fn();
const scrollYBefore = Object.getOwnPropertyDescriptor(window, "scrollY");

function open() {
  window.history.replaceState(null, "", "/sales/history");
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
}

/** What a sale opened from the list and left by its "Voltar" keeps in the tab. */
function leftASaleAt(scrollY: number, filters = {}) {
  rememberHistoryReturn(sessionStorage, ORGANIZATION.id, SALE.id, {
    filters: { ...NO_FILTERS, ...filters },
    scrollY,
  });
  armHistoryReturn(sessionStorage, SALE.id);
}

async function theRow() {
  // the customer is named in the pill too: only the one inside the row's link counts
  const row = await screen.findByText("Maria", { selector: "a span" });
  return row.closest("a") as HTMLAnchorElement;
}

/** The link would load another page: the test only needs what the click keeps. */
function openSale(link: HTMLAnchorElement) {
  // on the document, so it runs after the page's handler, which ignores a click already cancelled
  document.addEventListener("click", (event) => event.preventDefault(), {
    once: true,
  });
  fireEvent.click(link);
  armHistoryReturn(sessionStorage, SALE.id);
}

beforeEach(() => {
  sessionStorage.clear();
  list.mockReset().mockResolvedValue(PAGE);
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

describe("abrir uma venda pelo Histórico e voltar", () => {
  it("volta à mesma altura da lista", async () => {
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 420,
    });
    const first = open();
    openSale(await theRow());
    first.unmount();
    scrollTo.mockClear();

    open();
    await theRow();

    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 420 }));
  });

  it("volta com os filtros que valiam no toque, não com os da abertura", async () => {
    leftASaleAt(0, { customer: "Maria", status: "confirmed" });
    const first = open();
    await theRow();
    fireEvent.click(screen.getByRole("button", SITUATION_PILL));
    openSale(await theRow());
    first.unmount();

    open();
    await theRow();

    expect(screen.getByRole("button", CUSTOMER_PILL)).toBeTruthy();
    expect(screen.queryByRole("button", SITUATION_PILL)).toBeNull();
  });

  it("só rola depois de a lista chegar", async () => {
    let answer: (page: typeof PAGE) => void = () => undefined;
    list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    leftASaleAt(300);
    open();
    expect(scrollTo).not.toHaveBeenCalled();

    await act(async () => answer(PAGE));
    await theRow();

    await waitFor(() => expect(scrollTo.mock.calls).toEqual([[{ top: 300 }]]));
  });

  it("rola uma vez só: a lista que some e volta não leva a pessoa de volta", async () => {
    list
      .mockResolvedValueOnce(PAGE)
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValue(PAGE);
    leftASaleAt(300, { status: "confirmed" });
    open();
    await theRow();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", SITUATION_PILL));
    fireEvent.click(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );
    await theRow();
    // the scroll is an effect: give it the chance to run before saying it did not
    await act(async () => undefined);

    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
