// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../product-import/import-frame";
import { ProductImportDialog } from "../product-import/product-import-dialog";

const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const CONTINUE = "Continuar de onde parou";
const SKIP = /^Pular a linha \d+$/;
const STOP = "Parar depois desta linha";
const STOPPED = /^Entrada parada\./;
const NOW = new Date("2026-10-14T15:00:00.000Z");

/** Whether the server still fails the row; once it does not, a run stays on its row until told to stop. */
const server = vi.hoisted(() => ({
  failing: true,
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
// a row with no answer pauses the run with "Pular a linha" and "Continuar de onde parou" in the footer
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (_run: unknown, { signal }: { signal: AbortSignal }) => {
    if (server.failing) {
      return Promise.resolve({ kind: "interrupted" });
    }
    server.held.push(signal);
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

async function toPaused() {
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
  await user.click(button("Dar entrada em 2 produtos"));
  await screen.findByRole("button", { name: CONTINUE });
  clock += 800;
  server.failing = false;
  return user;
}

/** The run started again, and nobody asked it to stop. */
function expectRunning() {
  expect(server.held).toHaveLength(1);
  expect(server.held[0]?.aborted).toBe(false);
  expect(button(STOP).getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();
}

async function expectStopped() {
  expect(server.held[0]?.aborted).toBe(true);
  expect(await screen.findByText(STOPPED)).toBeTruthy();
}

beforeEach(() => {
  // the day of the ids is the day of the preview
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  server.failing = true;
  server.held = [];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([
  ["Continuar de onde parou", CONTINUE],
  ["Pular a linha", SKIP],
])(
  "Entrada de estoque, o clique duplo em '%s' não para a entrada",
  (_, restart) => {
    it("com o mouse, a entrada segue; o clique seguinte em parar para", async () => {
      const user = await toPaused();
      await user.click(button(restart));
      secondClick(button(STOP));
      expectRunning();

      await user.click(button(STOP));
      await expectStopped();
    });

    it("com dois toques em menos de 500 ms, a entrada segue; o toque depois disso para", async () => {
      const user = await toPaused();
      await tap(user, button(restart));
      clock += 200;
      await tap(user, button(STOP));
      expectRunning();

      clock += 800;
      await tap(user, button(STOP));
      await expectStopped();
    });

    it.each([
      ["Enter", "{Enter}"],
      ["espaço", " "],
    ])("o teclado para logo depois do toque, com %s", async (__, key) => {
      const user = await toPaused();
      await tap(user, button(restart));
      button(STOP).focus();
      await user.keyboard(key);
      await expectStopped();
    });
  }
);
