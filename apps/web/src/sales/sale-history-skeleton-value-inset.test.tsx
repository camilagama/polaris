// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { RowSkeleton } from "../ui/skeleton";
import {
  type HistoryState,
  historyLoaded,
  initialHistoryState,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const history = vi.hoisted(() => ({
  state: undefined as unknown as HistoryState,
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => history.workspace,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-history-period-total", () => ({
  useHistoryPeriodTotal: () => ({ kind: "none" }),
}));
vi.mock("./use-sale-history", () => ({
  useSaleHistory: (
    _organizationId: string,
    _local: unknown,
    initial: unknown
  ) => ({
    filters: initial,
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    reloadVersion: 0,
    setFilters: () => undefined,
    state: history.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
  timezone: "America/Sao_Paulo",
};

const SALE: SaleListEntryReadModel = {
  cancelledAt: null,
  confirmedAt: "2026-05-01T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: "00000000-0000-4000-8000-000000000001",
  itemCount: 2,
  occurredAt: "2026-05-01T12:00:00.000Z",
  occurredOn: "2026-05-01",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "1234.5",
};

const WHITESPACE = /\s+/;
const SPACING = /^(?:(md):)?(px|pr|gap)-(?:(\d+(?:\.\d+)?)|\[calc\((.+)\)\])$/;
const REM_TERM = /^([\d.]+)rem$/;

type Breakpoint = "base" | "md";

/** Tailwind spacing steps are a quarter of a rem; the arbitrary `calc(a+b)` values of the page are sums of rem. */
function remOf(step: string | undefined, calc: string | undefined): number {
  if (calc !== undefined) {
    return calc
      .split("+")
      .reduce((sum, term) => sum + Number(REM_TERM.exec(term)?.[1] ?? 0), 0);
  }
  return Number(step) / 4;
}

/** The last class of `property` that applies at the breakpoint (`md` falls back to the base one), in rem. */
function spacing(
  classes: string,
  properties: readonly string[],
  at: Breakpoint
): number {
  let found = 0;
  for (const name of classes.split(WHITESPACE)) {
    const match = SPACING.exec(name);
    const [, prefix, property, step, calc] = match ?? [];
    if (
      match !== null &&
      property !== undefined &&
      properties.includes(property) &&
      (prefix === undefined || at === "md")
    ) {
      found = remOf(step, calc);
    }
  }
  return found;
}

const classesOf = (element: Element | null | undefined): string =>
  element?.getAttribute("class") ?? "";

/** Room between the right edge of the figure and the right edge of the row, from the classes of the skeleton. */
function skeletonInset(row: Element, at: Breakpoint): number {
  const edge = spacing(classesOf(row.parentElement), ["px"], at);
  const spacer = row.lastElementChild;
  const reserved =
    spacer?.tagName === "SPAN" && classesOf(spacer).includes("size-4")
      ? 1 + spacing(classesOf(row), ["gap"], at)
      : 0;
  return edge + reserved;
}

/** The same from the classes of the real row: its padding, the chevron of 16 px and the gap before it. */
function rowInset(link: Element, at: Breakpoint): number {
  const classes = classesOf(link);
  const chevron =
    link.querySelector("svg.lucide-chevron-right") === null ? 0 : 1;
  return (
    spacing(classes, ["px"], at) +
    (chevron === 0 ? 0 : 1 + spacing(classes, ["gap"], at))
  );
}

const totalInset = (at: Breakpoint): number => {
  const total = document.querySelector("[data-list-total]");
  return spacing(classesOf(total), ["px", "pr"], at);
};

const renderPage = () =>
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );

const BREAKPOINTS: Breakpoint[] = ["base", "md"];

function measure(
  mode: "loading" | "ready",
  offline: boolean,
  at: Breakpoint
): { row: number; total: number } {
  history.workspace = offline ? { online: false } : null;
  history.state =
    mode === "loading"
      ? initialHistoryState()
      : historyLoaded(
          initialHistoryState(),
          { hasMore: false, sales: [SALE] },
          "k"
        );
  const { unmount } = renderPage();
  const row =
    mode === "loading"
      ? skeletonInset(
          document.querySelector('[data-slot="row-skeleton"]') as Element,
          at
        )
      : rowInset(document.querySelector("li > a, li > div") as Element, at);
  const total = totalInset(at);
  unmount();
  return { row, total };
}

beforeEach(() => {
  history.workspace = null;
});

afterEach(cleanup);

describe("o esqueleto do Histórico e o lugar onde os valores chegam", () => {
  it.each(BREAKPOINTS)(
    "com conexão (%s): a barra do valor e a do total terminam onde terminam o valor e o total da lista pronta, antes da seta",
    (at) => {
      const loading = measure("loading", false, at);
      const ready = measure("ready", false, at);
      expect(ready.row).toBeGreaterThan(spacing("px-2.5 md:px-4", ["px"], at));
      expect(loading.row).toBe(ready.row);
      expect(loading.total).toBe(ready.total);
      expect(loading.total).toBe(ready.row);
    }
  );

  it.each(BREAKPOINTS)(
    "sem conexão (%s): a lista pronta não tem seta, e o esqueleto e o total ficam na borda da linha como a lista",
    (at) => {
      const loading = measure("loading", true, at);
      const ready = measure("ready", true, at);
      expect(loading.row).toBe(ready.row);
      expect(loading.total).toBe(ready.total);
      expect(loading.total).toBe(ready.row);
    }
  );
});

describe("a peça RowSkeleton", () => {
  it("só reserva o lugar da seta quando pedido: Despesas e as outras listas seguem sem o espaçador", () => {
    const plain = renderToStaticMarkup(<RowSkeleton mark="none" value />);
    const withChevron = renderToStaticMarkup(
      <RowSkeleton chevron mark="none" value />
    );
    expect(plain).not.toContain("size-4");
    expect(withChevron).toContain('<span aria-hidden="true" class="size-4');
    expect(
      renderToStaticMarkup(<RowSkeleton chevron mark="none" />)
    ).not.toContain("size-4");
  });
});
