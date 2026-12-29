// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "./import-frame";
import { importTemplateCsv } from "./import-model";
import { ProductImportDialog } from "./product-import-dialog";

const CONTINUE = "Continuar de onde parou";
const SKIP = /^Pular a linha \d+$/;
const STOP = "Parar depois desta linha";
const STOP_AT_ONCE = "Parar a importação";
const STOPPED = /^Importação parada\./;
const NOW = new Date("2026-10-14T15:00:00.000Z");

/** Whether the server still fails the row; once it does not, a run stays on its row until told to stop. */
const server = vi.hoisted(() => ({
  busy: false,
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
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    product: { namesExisting: () => Promise.resolve({ names: [] }) },
  },
}));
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
  runImport: (
    _run: unknown,
    {
      onPause,
      signal,
    }: { onPause: (resumeAt: number) => void; signal: AbortSignal }
  ) => {
    if (server.failing) {
      return Promise.resolve({ kind: "interrupted" });
    }
    server.held.push(signal);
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
  await user.upload(
    screen.getByLabelText("Escolher arquivo"),
    new File([`${importTemplateCsv()}Boné\nMeia\n`], "planilha.csv", {
      type: "text/csv",
    })
  );
  clock += 800;
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  await user.click(button("Importar 2 produtos"));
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
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  server.busy = false;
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
  "Importar produtos, o clique duplo em '%s' não para a importação",
  (_, restart) => {
    it("com o mouse, a importação segue; o clique seguinte em parar para", async () => {
      const user = await toPaused();
      await user.click(button(restart));
      secondClick(button(STOP));
      expectRunning();

      await user.click(button(STOP));
      await expectStopped();
    });

    it("com dois toques em menos de 500 ms, a importação segue; o toque depois disso para", async () => {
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

describe("Importar produtos, a pausa do regime logo depois de continuar", () => {
  it("o segundo clique em 'Parar a importação' não para; o clique seguinte para", async () => {
    const user = await toPaused();
    server.busy = true;
    await user.click(button(CONTINUE));
    secondClick(button(STOP_AT_ONCE));
    expect(server.held[0]?.aborted).toBe(false);

    await user.click(button(STOP_AT_ONCE));
    await expectStopped();
  });
});
