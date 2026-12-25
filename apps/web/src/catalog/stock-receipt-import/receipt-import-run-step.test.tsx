// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportStep } from "../product-import/import-model";
import { IMPORT_OFFLINE_ID } from "../product-import/import-frame";
import { ReceiptImportBody } from "./receipt-import-body";
import {
  createReceiptRun,
  type ReceiptPlanRow,
  type ReceiptRun,
  type ReceiptSendResult,
} from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

const NOW = new Date("2026-12-19T15:00:00Z");
const MINUTE_MS = 60_000;
const BUSY_TEXT = /^O Polaris está ocupado/;
const PROGRESS_TITLE = /^Dando entrada em/;
const SKIP_BUTTON = /^Pular a linha/;
const ESTIMATE = /cerca de/;
const KEEP_USING = /^Você pode continuar usando o Polaris/;
const CHECK_BALANCE =
  "O que entrou fica. Confira o saldo no Estoque antes de continuar.";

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

/** A run of `count` rows from line 2, the first ones already answered with `answers`. */
function runOf(
  count: number,
  answers: ReceiptSendResult["status"][] = []
): { plan: ReceiptImportState["plan"]; run: ReceiptRun } {
  const rows = Array.from({ length: count }, (_, index) => ready(index + 2));
  const run = createReceiptRun(rows, "2026-12-19", () => "import-id");
  for (const [index, status] of answers.entries()) {
    run.results.set(index + 2, { rowNumber: index + 2, status });
  }
  run.nextIndex = answers.length;
  return {
    plan: {
      ignoredHeaders: [],
      ready: rows,
      refused: [],
      today: "2026-12-19",
      total: count,
    },
    run,
  };
}

const skip = vi.fn();
const continueRun = vi.fn();
const finish = vi.fn();
const onStop = vi.fn();
const actions = {
  continueRun,
  finish,
  skip,
} as unknown as ReceiptImportActions;

interface Screen {
  online?: boolean;
  pace?: ReceiptImportState["pace"];
  sent: ReturnType<typeof runOf>;
  step: ImportStep;
  stopping?: boolean;
}

function body({
  online = true,
  pace = null,
  sent,
  step,
  stopping = false,
}: Screen) {
  const state: ReceiptImportState = {
    file: null,
    fileProblem: null,
    pace,
    plan: sent.plan,
    reading: false,
    run: sent.run,
    step,
  };
  return (
    <ReceiptImportBody
      actions={actions}
      bodyRef={null}
      offline={online ? null : <p id={IMPORT_OFFLINE_ID}>Sem conexão</p>}
      onClose={vi.fn()}
      online={online}
      onStop={onStop}
      state={state}
      stopping={stopping}
      timeZone="America/Sao_Paulo"
    />
  );
}

const paused = (
  pause: Extract<ImportStep, { kind: "paused" }>["pause"]
): ImportStep => ({ kind: "paused", pause });

const busy: ImportStep = {
  kind: "paused_busy",
  resumeAt: NOW.getTime() + 5 * MINUTE_MS,
};

/** A pace that has enough answered rows to estimate from, as the app keeps it through a wait or a pause. */
const estimable = () => ({
  pace: { fromIndex: 0, startedAt: NOW.getTime() - 3 * MINUTE_MS },
  sent: runOf(10, new Array(4).fill("received")),
});

const button = (name: string) => screen.getByRole("button", { name });
const barText = () =>
  screen.getByRole("progressbar").getAttribute("aria-valuetext");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("an entry by file while it runs", () => {
  it("says only that the Polaris is busy, and offers to stop the entry, during the wait", () => {
    render(body({ ...estimable(), step: busy }));

    expect(screen.getByText(BUSY_TEXT)).toBeTruthy();
    expect(screen.queryByText(PROGRESS_TITLE)).toBeNull();
    expect(screen.queryByText(ESTIMATE)).toBeNull();
    expect(button("Parar a entrada")).toBeTruthy();
  });

  it("does not ask to stop again once it is stopping", () => {
    render(body({ sent: runOf(2), step: { kind: "running" }, stopping: true }));

    const stop = button("Parando depois desta linha…");

    fireEvent.click(stop);

    expect(stop.getAttribute("aria-disabled")).toBe("true");
    expect(onStop).not.toHaveBeenCalled();
  });

  it("estimates the time left from the rows answered since it last started", () => {
    render(
      body({
        pace: { fromIndex: 3, startedAt: NOW.getTime() - 3 * MINUTE_MS },
        sent: runOf(10, new Array(6).fill("received")),
        step: { kind: "running" },
      })
    );

    expect(screen.getByText("Faltam cerca de 4 minutos.")).toBeTruthy();
  });

  it("reads the new count on the bar after a row is answered", () => {
    const sent = runOf(2);
    const step: ImportStep = { kind: "running" };
    const view = render(body({ sent, step }));
    expect(barText()).toBe("0 de 2 produtos");

    sent.run.nextIndex = 1;
    view.rerender(body({ sent, step }));

    expect(barText()).toBe("1 de 2 produtos");
  });
});

describe("an entry by file that paused", () => {
  it("shows no estimate, no invitation to keep working and no refusal alert on a stop", () => {
    render(body({ ...estimable(), step: paused({ kind: "stopped" }) }));

    expect(screen.queryByText(ESTIMATE)).toBeNull();
    expect(screen.queryByText(KEEP_USING)).toBeNull();
    expect(screen.queryByText(CHECK_BALANCE)).toBeNull();
  });

  it("counts as entered the rows already in from the same file", () => {
    render(
      body({
        sent: runOf(3, ["received", "repeated"]),
        step: paused({ kind: "stopped" }),
      })
    );

    expect(
      screen.getByText(
        "Entrada parada. 2 produtos já tiveram entrada; 1 falta."
      )
    ).toBeTruthy();
  });

  it("offers to leave out the row with no answer, and to go on", () => {
    render(
      body({
        sent: runOf(3, ["received"]),
        step: paused({ kind: "interrupted" }),
      })
    );

    fireEvent.click(button("Pular a linha 3"));
    fireEvent.click(button("Continuar de onde parou"));

    expect(skip).toHaveBeenCalledTimes(1);
    expect(continueRun).toHaveBeenCalledTimes(1);
  });

  it("neither skips nor goes on with no connection", () => {
    render(
      body({
        online: false,
        sent: runOf(3, ["received"]),
        step: paused({ kind: "interrupted" }),
      })
    );
    const leaveOut = button("Pular a linha 3");
    const goOn = button("Continuar de onde parou");

    fireEvent.click(leaveOut);
    fireEvent.click(goOn);

    expect(leaveOut.getAttribute("aria-disabled")).toBe("true");
    expect(goOn.getAttribute("aria-disabled")).toBe("true");
    expect(goOn.getAttribute("aria-describedby")).toBe(IMPORT_OFFLINE_ID);
    expect(skip).not.toHaveBeenCalled();
    expect(continueRun).not.toHaveBeenCalled();
  });

  it("does not offer to leave a row out when the pause is the connection", () => {
    render(
      body({
        sent: runOf(3, ["received"]),
        step: paused({ kind: "offline" }),
      })
    );

    expect(button("Continuar de onde parou")).toBeTruthy();
    expect(screen.queryByRole("button", { name: SKIP_BUTTON })).toBeNull();
  });

  it("asks to check the balance when the server refused the send", () => {
    render(
      body({
        sent: runOf(3, ["received"]),
        step: paused({
          kind: "refused",
          message: "O Polaris recusou o envio.",
        }),
      })
    );

    expect(screen.getByText(CHECK_BALANCE)).toBeTruthy();
  });
});
