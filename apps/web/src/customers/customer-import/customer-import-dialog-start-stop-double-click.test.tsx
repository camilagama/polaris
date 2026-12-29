// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
const SEE_RESULT = "Ver o resultado";
const STOP = "Parar depois desta linha";
const ANOTHER_FILE = "Importar outro arquivo";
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

const button = (name: string) => screen.getByRole("button", { name });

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
      ["Nome;Telefone\nAna;11911111111\nBia;11922222222\n"],
      "clientes.csv",
      { type: "text/csv" }
    )
  );
  clock += 800;
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  return user;
}

async function toRunning() {
  const user = await toPreview();
  await user.click(button("Criar 2 clientes"));
  await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  clock += 800;
  return user;
}

const paused = () => screen.findByRole("button", { name: CONTINUE });

/** The run stays stopped: nothing was sent again, and the dialog did not leave the pause. */
function expectStillPaused() {
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(button(CONTINUE)).toBeTruthy();
  expect(screen.queryByRole("button", { name: ANOTHER_FILE })).toBeNull();
}

async function expectActed(born: string) {
  if (born === SEE_RESULT) {
    expect(
      await screen.findByRole("button", { name: ANOTHER_FILE })
    ).toBeTruthy();
    expect(api.create).toHaveBeenCalledTimes(1);
  } else {
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
  }
}

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  // the row stays on its way until the stop aborts its call: the pause comes at once
  api.create.mockReset().mockImplementation(
    (_input: unknown, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      })
  );
  api.findPossibleDuplicates.mockReset().mockResolvedValue({ matches: [] });
  api.list.mockReset().mockResolvedValue({ customers: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each([[SEE_RESULT], [CONTINUE]])(
  "Importar clientes, o clique duplo em parar não aciona '%s', que nasce no lugar",
  (born) => {
    it("não age no segundo clique do mouse; o clique seguinte age", async () => {
      const user = await toRunning();
      await user.click(button(STOP));
      await paused();
      secondClick(button(born));
      expectStillPaused();

      await user.click(button(born));
      await expectActed(born);
    });

    it("não age no segundo toque em menos de 500 ms; o toque depois disso age", async () => {
      const user = await toRunning();
      await tap(user, button(STOP));
      await paused();
      clock += 200;
      await tap(user, button(born));
      expectStillPaused();

      clock += 400;
      await tap(user, button(born));
      await expectActed(born);
    });

    it("age com Enter logo depois do toque em parar", async () => {
      const user = await toRunning();
      await tap(user, button(STOP));
      await paused();
      button(born).focus();
      await user.keyboard("{Enter}");
      await expectActed(born);
    });
  }
);

describe("Importar clientes, o toque duplo no botão que começa o envio", () => {
  it("não para o envio que começou; o toque depois de 500 ms para", async () => {
    const user = await toPreview();
    await tap(user, button("Criar 2 clientes"));
    await screen.findByRole("button", { name: "Parar depois desta linha" });
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    clock += 200;
    await tap(user, button(STOP));
    expect(button(STOP).getAttribute("aria-disabled")).toBeNull();
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: CONTINUE })).toBeNull();

    clock += 400;
    await tap(user, button(STOP));
    await paused();
  });

  it("para com Enter logo depois do toque", async () => {
    const user = await toPreview();
    await tap(user, button("Criar 2 clientes"));
    await screen.findByRole("button", { name: "Parar depois desta linha" });
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    button(STOP).focus();
    await user.keyboard("{Enter}");
    await paused();
  });
});
