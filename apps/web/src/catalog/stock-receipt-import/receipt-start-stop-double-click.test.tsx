// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../product-import/import-frame";
import { ProductImportDialog } from "../product-import/product-import-dialog";
import type { ReceiptRun } from "./receipt-send";

const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const CONTINUE = "Continuar de onde parou";
const SEE_RESULT = "Ver o resultado";
const SKIP = /^Pular a linha \d+$/;
const ANOTHER_FILE = "Dar entrada com outro arquivo";
const NOW = new Date("2026-10-14T15:00:00.000Z");

/** Every run stays on its row until told to stop. */
const server = vi.hoisted(() => ({
  /** The pause of the regime is on: no row is on its way. */
  busy: false,
  /** The pause before was the longest one: a stop then also offers "Pular a linha". */
  ceiling: false,
  held: [] as AbortSignal[],
}));
let clock = 0;
const noop = () => undefined;
const keepFocus = () => true;

vi.mock("../../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: false,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../../lib/orpc", () => {
  const entry = (n: number, productName: string) => ({
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-00000000000${n}`,
    productName,
    productStatus: "active",
    quantity: 5,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-00000000000${n}`,
    version: 1,
  });
  return {
    orpcClient: {
      billing: { readPlan: vi.fn() },
      inventory: {
        listBalances: () =>
          Promise.resolve({
            entries: [entry(1, "Camiseta"), entry(2, "Caneca")],
            nextCursor: null,
          }),
        receiveStock: vi.fn(),
      },
    },
  };
});
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (
    run: ReceiptRun,
    {
      onPause,
      signal,
    }: { onPause: (resumeAt: number) => void; signal: AbortSignal }
  ) => {
    server.held.push(signal);
    run.regime.lastPauseAtCeiling = server.ceiling;
    if (server.busy) {
      onPause(NOW.getTime() + 60_000);
    }
    return new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve({ kind: "aborted" }));
    });
  },
}));

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string | RegExp) => screen.getByRole("button", { name });

/** A finger on the button, as Android Chrome reports it: every tap is a click of its own (`detail` 1). */
const tap = (user: User, target: Element) =>
  user.pointer({ keys: "[TouchA]", target });

/** The second click of a double click of the mouse, on the button that came to stand under the pointer. */
function secondClick(target: Element) {
  fireEvent.pointerDown(target, { pointerType: "mouse" });
  fireEvent.click(target, { detail: 2 });
}

async function toPreview() {
  const user = userEvent.setup({ delay: null });
  render(
    <ProductImportDialog
      categories={[]}
      finalFocus={keepFocus}
      onClose={noop}
      onClosed={noop}
      onEntered={noop}
      onShowProducts={noop}
      open
    />
  );
  await user.click(screen.getByRole("radio", { name: RECEIPT_MODE }));
  await user.upload(
    screen.getByLabelText("Escolher arquivo"),
    new File(
      [
        "Nome;Quantidade;Custo de cada unidade\nCamiseta;3;10,00\nCaneca;1;10,00\n",
      ],
      "planilha.csv",
      { type: "text/csv" }
    )
  );
  clock += 800;
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  return user;
}

async function toRunning(stop: string) {
  const user = await toPreview();
  await user.click(button("Dar entrada em 2 produtos"));
  await screen.findByRole("button", { name: stop });
  clock += 800;
  return user;
}

const paused = () => screen.findByRole("button", { name: CONTINUE });

/** The run stays stopped: nothing was sent again, and the dialog did not leave the pause. */
function expectStillPaused() {
  expect(server.held).toHaveLength(1);
  expect(server.held[0]?.aborted).toBe(true);
  expect(button(CONTINUE)).toBeTruthy();
  expect(screen.queryByRole("button", { name: ANOTHER_FILE })).toBeNull();
}

async function expectActed(born: string | RegExp) {
  if (born === SEE_RESULT) {
    expect(
      await screen.findByRole("button", { name: ANOTHER_FILE })
    ).toBeTruthy();
    expect(server.held).toHaveLength(1);
  } else {
    await vi.waitFor(() => expect(server.held).toHaveLength(2));
    expect(server.held[1]?.aborted).toBe(false);
  }
}

beforeEach(() => {
  // the day of the ids is the day of the preview
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  server.busy = false;
  server.ceiling = false;
  server.held = [];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([
  ["Parar depois desta linha", false],
  ["Parar a entrada", true],
])(
  "Entrada de estoque, o clique duplo em '%s' não aciona o botão que nasce no lugar",
  (stop, busy) => {
    describe.each([
      [SEE_RESULT, SEE_RESULT, false],
      [CONTINUE, CONTINUE, false],
      ["Pular a linha", SKIP, true],
    ])("'%s'", (_, born, ceiling) => {
      beforeEach(() => {
        server.busy = busy;
        server.ceiling = ceiling;
      });

      it("não age no segundo clique do mouse; o clique seguinte age", async () => {
        const user = await toRunning(stop);
        await user.click(button(stop));
        await paused();
        secondClick(button(born));
        expectStillPaused();

        await user.click(button(born));
        await expectActed(born);
      });

      it("não age no segundo toque em menos de 500 ms; o toque depois disso age", async () => {
        const user = await toRunning(stop);
        await tap(user, button(stop));
        await paused();
        clock += 200;
        await tap(user, button(born));
        expectStillPaused();

        clock += 400;
        await tap(user, button(born));
        await expectActed(born);
      });

      it("age com Enter logo depois do toque em parar", async () => {
        const user = await toRunning(stop);
        await tap(user, button(stop));
        await paused();
        button(born).focus();
        await user.keyboard("{Enter}");
        await expectActed(born);
      });
    });
  }
);

describe("Entrada de estoque, o toque duplo no botão que começa o envio", () => {
  it("não para o envio que começou; o toque depois de 500 ms para", async () => {
    const user = await toPreview();
    await tap(user, button("Dar entrada em 2 produtos"));
    await screen.findByRole("button", { name: "Parar depois desta linha" });
    clock += 200;
    await tap(user, button("Parar depois desta linha"));
    expect(server.held).toHaveLength(1);
    expect(server.held[0]?.aborted).toBe(false);
    expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();

    clock += 400;
    await tap(user, button("Parar depois desta linha"));
    await paused();
  });

  it("para com Enter logo depois do toque", async () => {
    const user = await toPreview();
    await tap(user, button("Dar entrada em 2 produtos"));
    await screen.findByRole("button", { name: "Parar depois desta linha" });
    button("Parar depois desta linha").focus();
    await user.keyboard("{Enter}");
    await paused();
  });
});
