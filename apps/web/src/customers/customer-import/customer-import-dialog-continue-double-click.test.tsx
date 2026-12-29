// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../../catalog/product-import/import-frame";
import { CustomerImportDialog } from "./customer-import-dialog";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const CONTINUE = "Continuar de onde parou";
const SKIP = /^Pular a linha \d+$/;
const STOP = "Parar depois desta linha";
const STOPPED = /^Importação parada\./;
let clock = 0;
/** Answers the row the run that started again has on its way. */
let answer: () => void = () => undefined;
const noop = () => undefined;
const keepFocus = () => true;

vi.mock("../../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: true,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../../lib/orpc", () => ({
  orpcClient: { customer: api },
}));
vi.mock("../../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
vi.mock("../../catalog/product-import-send", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../catalog/product-import-send")
  >()),
  IMPORT_CALL_INTERVAL_MS: 0,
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

/** The second row never gets an answer: the run pauses with "Pular a linha" and "Continuar de onde parou". */
async function toPaused() {
  const user = userEvent.setup({ delay: null });
  render(
    <CustomerImportDialog
      finalFocus={keepFocus}
      onClose={noop}
      onClosed={noop}
      onEntered={noop}
      onShowCustomers={noop}
      open
    />
  );
  const input = screen
    .getByRole("dialog")
    .querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) {
    throw new Error("file input missing");
  }
  await user.upload(
    input,
    new File(
      [
        "Nome;Telefone\nAna;11911111111\nBia;11922222222\nCaio;11933333333\nDora;11944444444\n",
      ],
      "clientes.csv",
      { type: "text/csv" }
    )
  );
  clock += 800;
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  await user.click(button("Criar 4 clientes"));
  await screen.findByRole("button", { name: CONTINUE });
  clock += 800;
  api.create.mockClear().mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = () => resolve({});
      })
  );
  return user;
}

/** The run started again, and nobody asked it to stop. */
async function expectRunning() {
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(button(STOP).getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();
}

/** The stop was taken: the row on its way gets its answer, and no other row goes. */
async function expectStopped() {
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(
    button("Parando depois desta linha…").getAttribute("aria-disabled")
  ).toBe("true");
  answer();
  expect(await screen.findByText(STOPPED)).toBeTruthy();
  expect(api.create).toHaveBeenCalledTimes(1);
}

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  api.create
    .mockReset()
    .mockResolvedValueOnce({})
    .mockRejectedValue(new TypeError("Failed to fetch"));
  // a row tried again looks first for who already has its phone
  api.findPossibleDuplicates.mockReset().mockResolvedValue({ matches: [] });
  api.list.mockReset().mockResolvedValue({ customers: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each([
  ["Continuar de onde parou", CONTINUE],
  ["Pular a linha", SKIP],
])(
  "Importar clientes, o clique duplo em '%s' não para a importação",
  (_, restart) => {
    it("com o mouse, a importação segue; o clique seguinte em parar para", async () => {
      const user = await toPaused();
      await user.click(button(restart));
      secondClick(button(STOP));
      await expectRunning();

      await user.click(button(STOP));
      await expectStopped();
    });

    it("com dois toques em menos de 500 ms, a importação segue; o toque depois disso para", async () => {
      const user = await toPaused();
      await tap(user, button(restart));
      clock += 200;
      await tap(user, button(STOP));
      await expectRunning();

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
