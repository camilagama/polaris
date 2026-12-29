// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../../catalog/product-import/import-frame";
import { CustomerImportDialog } from "./customer-import-dialog";

const SEE_RESULT = { name: "Ver o resultado" };
const ANOTHER = { name: "Importar outro arquivo" };
const SHOW = { name: "Ver os clientes" };

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const onShowCustomers = vi.fn();
let clock = 0;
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

const button = (name: { name: string }) => screen.getByRole("button", name);

/** A finger on the button, as Android Chrome reports it: every tap is a click of its own (`detail` 1). */
const tap = (user: User, target: Element) =>
  user.pointer({ keys: "[TouchA]", target });

/** The second click of a double click of the mouse, on the button that came to stand under the pointer. */
function secondClick(target: Element) {
  fireEvent.pointerDown(target, { pointerType: "mouse" });
  fireEvent.click(target, { detail: 2 });
}

const onStep = (kind: "file" | "result") =>
  screen.queryByText(importStepText(kind)) !== null;

const failedList = () =>
  screen.queryByRole("table", { name: "Linhas que não entraram" });

/** The server refuses the call: the run pauses at once, and the footer has "Ver o resultado". */
async function toPaused() {
  const user = userEvent.setup({ delay: null });
  render(
    <CustomerImportDialog
      finalFocus={keepFocus}
      onClose={noop}
      onClosed={noop}
      onEntered={noop}
      onShowCustomers={onShowCustomers}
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
    new File(["Nome;Telefone\nAna;11911111111\n"], "clientes.csv", {
      type: "text/csv",
    })
  );
  clock += 800;
  await user.click(button({ name: "Ver a prévia" }));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  await user.click(button({ name: "Criar 1 cliente" }));
  await screen.findByRole("button", SEE_RESULT);
  clock += 800;
  return user;
}

const ACTIONS = [
  {
    acted: () => (onStep("file") ? 1 : 0),
    name: ANOTHER,
  },
  {
    acted: () => onShowCustomers.mock.calls.length,
    name: SHOW,
  },
];

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  api.create.mockReset().mockRejectedValue({ code: "FORBIDDEN" });
  api.list.mockReset().mockResolvedValue({ customers: [] });
  onShowCustomers.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(ACTIONS)(
  "Importar clientes, o clique duplo em 'Ver o resultado' não aciona $name.name",
  ({ acted, name }) => {
    function expectStillReading() {
      expect(acted()).toBe(0);
      expect(onStep("result")).toBe(true);
      expect(failedList()).not.toBeNull();
    }

    it("com o mouse, fica no resultado; o clique seguinte age uma vez", async () => {
      const user = await toPaused();
      await user.click(button(SEE_RESULT));
      secondClick(button(name));
      expectStillReading();

      await user.click(button(name));
      expect(acted()).toBe(1);
    });

    it("com dois toques em menos de 500 ms, fica no resultado; o toque depois de ler age uma vez", async () => {
      const user = await toPaused();
      await tap(user, button(SEE_RESULT));
      clock += 200;
      await tap(user, button(name));
      expectStillReading();

      clock += 800;
      await tap(user, button(name));
      expect(acted()).toBe(1);
    });

    it.each([
      ["Enter", "{Enter}"],
      ["espaço", " "],
    ])("o teclado age sem espera, com %s", async (_, key) => {
      const user = await toPaused();
      await tap(user, button(SEE_RESULT));
      button(name).focus();
      await user.keyboard(key);
      expect(acted()).toBe(1);
    });
  }
);
