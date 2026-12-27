// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp } from "../../app-shell/address";
import { ListLeaveScope } from "../../lib/list-return-leave";
import { ReceiptImportBody } from "./receipt-import-body";
import type { ReceiptPlan } from "./receipt-import-model";
import {
  createReceiptRun,
  type ReceiptPlanRow,
  type ReceiptRun,
} from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

const steps = vi.hoisted(() => [] as Array<() => void>);
const organization = vi.hoisted(() => ({ role: "owner" }));

vi.mock("../../app-shell/address", () => ({ navigateInApp: vi.fn() }));
vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organization }),
}));
vi.mock("@/ui/dialog-history", () => ({
  dialogEntries: () => ({
    afterSteps: (run: () => void) => {
      steps.push(run);
    },
  }),
}));

const STOCK_LABEL = "Ver o estoque";
const ANOTHER_LABEL = "Dar entrada com outro arquivo";
const CLOSE_LABEL = "Concluir";

const ready = (rowNumber: number): ReceiptPlanRow => ({
  balanceAfter: 8,
  balanceBefore: 5,
  commandId: `command-${rowNumber}`,
  productId: `product-${rowNumber}`,
  productName: `Camiseta ${rowNumber}`,
  quantity: 3,
  rowNumber,
  source: { name: "Camiseta", quantity: "3", unitCost: "10,00" },
  unitCost: "10.00",
  variantId: `variant-${rowNumber}`,
});

const planOf = (
  rows: readonly ReceiptPlanRow[],
  refused: ReceiptPlan["refused"] = []
): ReceiptPlan => ({
  ignoredHeaders: [],
  ready: rows,
  refused,
  today: "2026-12-19",
  total: rows.length + refused.length,
});

const refusedRow: ReceiptPlan["refused"][number] = {
  errors: [{ column: null, message: "Produto não encontrado" }],
  rowNumber: 9,
  source: { name: "Nada", quantity: "3", unitCost: "10,00" },
};

function runWith(
  rows: readonly ReceiptPlanRow[],
  status: "received" | "refused" | "repeated" | null
): ReceiptRun {
  const run = createReceiptRun(rows, "2026-12-19", () => "import-id");
  if (status !== null) {
    for (const row of rows) {
      run.results.set(row.rowNumber, { rowNumber: row.rowNumber, status });
    }
  }
  return run;
}

const onClose = vi.fn();
const actions = { reset: vi.fn() } as unknown as ReceiptImportActions;

function renderResult(
  plan: ReceiptPlan,
  run: ReceiptRun,
  { keepList = () => undefined }: { keepList?: () => void } = {}
) {
  const state = {
    file: null,
    fileProblem: null,
    pace: null,
    plan,
    reading: false,
    run,
    step: { kind: "result", limit: false },
  } as ReceiptImportState;
  return render(
    <ListLeaveScope value={keepList}>
      <ReceiptImportBody
        actions={actions}
        bodyRef={null}
        offline={null}
        onClose={onClose}
        online
        onStop={vi.fn()}
        state={state}
        stopping={false}
        timeZone="America/Sao_Paulo"
      />
    </ListLeaveScope>
  );
}

const footerButtons = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>(
    '[data-slot="dialog-footer"] [data-slot="button"]'
  ),
];

const stockLink = (container: HTMLElement) =>
  footerButtons(container).find((item) => item.textContent === STOCK_LABEL) ??
  null;

const finishSteps = () => {
  const pending = steps.splice(0, steps.length);
  act(() => {
    for (const run of pending) {
      run();
    }
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  steps.length = 0;
  organization.role = "owner";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Ver o estoque in the result of an entry by file", () => {
  it("puts the link first, then the other file, then the one button of ink", () => {
    const rows = [ready(2)];
    const { container } = renderResult(planOf(rows), runWith(rows, "received"));

    const buttons = footerButtons(container);
    expect(buttons.map((item) => item.textContent)).toEqual([
      STOCK_LABEL,
      ANOTHER_LABEL,
      CLOSE_LABEL,
    ]);
    expect(
      buttons.map((item) => item.className.includes("bg-primary"))
    ).toEqual([false, false, true]);
    expect(buttons.map((item) => item.tagName)).toEqual([
      "A",
      "BUTTON",
      "BUTTON",
    ]);
    expect(buttons[0]?.getAttribute("href")).toBe("/inventory");
  });

  it("shows with a row not confirmed even when nothing entered", () => {
    const rows = [ready(2)];
    const { container } = renderResult(planOf(rows), runWith(rows, null));

    expect(stockLink(container)).not.toBeNull();
  });

  it("is not there when nothing entered and nothing is unconfirmed", () => {
    const rows = [ready(2)];
    const refused = renderResult(planOf(rows), runWith(rows, "refused"));
    expect(
      footerButtons(refused.container).map((item) => item.textContent)
    ).toEqual([ANOTHER_LABEL, CLOSE_LABEL]);
    cleanup();

    const repeated = renderResult(planOf(rows), runWith(rows, "repeated"));
    expect(
      footerButtons(repeated.container).map((item) => item.textContent)
    ).toEqual([ANOTHER_LABEL, CLOSE_LABEL]);
    cleanup();

    const onlyRefused = renderResult(
      planOf([], [refusedRow]),
      runWith([], null)
    );
    expect(
      footerButtons(onlyRefused.container).map((item) => item.textContent)
    ).toEqual([ANOTHER_LABEL, CLOSE_LABEL]);
  });

  it("is not there for a role that cannot read the stock", () => {
    organization.role = "no-such-role";
    const rows = [ready(2)];
    const { container } = renderResult(planOf(rows), runWith(rows, "received"));

    expect(footerButtons(container).map((item) => item.textContent)).toEqual([
      ANOTHER_LABEL,
      CLOSE_LABEL,
    ]);
  });

  it("closes the dialog and opens the Estoque inside the app on a plain click", () => {
    const rows = [ready(2)];
    const { container } = renderResult(planOf(rows), runWith(rows, "received"));
    const link = stockLink(container);
    if (!link) {
      throw new Error("Ver o estoque não está na tela");
    }

    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(navigateInApp).not.toHaveBeenCalled();

    act(() => {
      vi.runAllTimers();
    });
    expect(navigateInApp).not.toHaveBeenCalled();

    finishSteps();
    expect(navigateInApp).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledWith("/inventory");
  });

  it("does not leave twice on a second click before the first one finished", () => {
    const rows = [ready(2)];
    const { container } = renderResult(planOf(rows), runWith(rows, "received"));
    const link = stockLink(container);
    if (!link) {
      throw new Error("Ver o estoque não está na tela");
    }

    fireEvent.click(link);
    fireEvent.click(link);
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
  ])(
    "keeps the dialog open on %s+click, for the browser to open a new tab",
    (_key, modifier) => {
      const rows = [ready(2)];
      const { container } = renderResult(
        planOf(rows),
        runWith(rows, "received")
      );
      const link = stockLink(container);
      if (!link) {
        throw new Error("Ver o estoque não está na tela");
      }

      const notPrevented = fireEvent.click(link, modifier);
      act(() => {
        vi.runAllTimers();
      });
      finishSteps();

      expect(notPrevented).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      expect(navigateInApp).not.toHaveBeenCalled();
      expect(steps).toHaveLength(0);
    }
  );

  it("asks the list to keep its choice right before it goes", () => {
    const rows = [ready(2)];
    const keepList = vi.fn();
    const { container } = renderResult(
      planOf(rows),
      runWith(rows, "received"),
      {
        keepList,
      }
    );
    const link = stockLink(container);
    if (!link) {
      throw new Error("Ver o estoque não está na tela");
    }

    fireEvent.click(link);
    act(() => {
      vi.runAllTimers();
    });
    // the dialog's entry of the history has not left yet
    expect(keepList).not.toHaveBeenCalled();
    finishSteps();

    expect(keepList).toHaveBeenCalledTimes(1);
    expect(keepList.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(navigateInApp).mock.invocationCallOrder[0] as number
    );
  });
});
