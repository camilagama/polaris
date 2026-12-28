// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../../catalog/product-import/import-frame";
import { CustomerImportDialog } from "./customer-import-dialog";

const PREVIEW = { name: "Ver a prévia" };
const BACK = { name: "Voltar" };
const CANCEL = { name: "Cancelar" };
const CREATE = { name: "Criar 1 cliente" };

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const onClose = vi.fn();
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

const inPreview = () => screen.findByText(importStepText("preview"));

/** The run starts at the confirm: the step leaves the preview. */
const sends = () => (screen.queryByText(importStepText("preview")) ? 0 : 1);

async function open() {
  const user = userEvent.setup({ delay: null });
  render(
    <CustomerImportDialog
      finalFocus={keepFocus}
      onClose={onClose}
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
    new File(["Nome;Telefone\nAna;11911111111\n"], "clientes.csv", {
      type: "text/csv",
    })
  );
  clock += 800;
  return user;
}

async function toPreview(user: User) {
  await user.click(button(PREVIEW));
  await inPreview();
  clock += 800;
}

/** A read of the file that answers only when the test says. */
function heldRead() {
  let arrive: () => void = noop;
  const answer = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { answer, arrive: () => arrive() };
}

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  api.create.mockReset().mockReturnValue(new Promise(() => undefined));
  api.list.mockReset().mockResolvedValue({ customers: [] });
  onClose.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Importar clientes: o clique duplo não importa", () => {
  it("um clique duplo do mouse em 'Ver a prévia' para na prévia; o clique seguinte importa", async () => {
    const user = await open();
    await user.click(button(PREVIEW));
    await inPreview();
    secondClick(button(CREATE));
    expect(sends()).toBe(0);
    expect(api.create).not.toHaveBeenCalled();

    await user.click(button(CREATE));
    expect(sends()).toBe(1);
  });

  it("dois toques em menos de 500 ms em 'Ver a prévia' param na prévia; o toque depois de ler importa", async () => {
    const user = await open();
    await tap(user, button(PREVIEW));
    await inPreview();
    clock += 200;
    await tap(user, button(CREATE));
    expect(sends()).toBe(0);

    clock += 800;
    await tap(user, button(CREATE));
    expect(sends()).toBe(1);
  });

  it("com a leitura demorada, o toque logo depois de a prévia aparecer não importa", async () => {
    const read = heldRead();
    api.list.mockReturnValue(read.answer.then(() => ({ customers: [] })));
    const user = await open();
    await tap(user, button(PREVIEW));
    clock += 3000;
    await act(async () => read.arrive());
    await inPreview();
    clock += 100;
    await tap(user, button(CREATE));
    expect(sends()).toBe(0);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["espaço", " "],
  ])("o teclado importa sem espera, com %s", async (_, key) => {
    const user = await open();
    await tap(user, button(PREVIEW));
    await inPreview();
    button(CREATE).focus();
    await user.keyboard(key);
    expect(sends()).toBe(1);
  });

  it("um clique duplo do mouse em 'Voltar' não fecha; o clique seguinte em 'Cancelar' fecha", async () => {
    const user = await open();
    await toPreview(user);
    await user.click(button(BACK));
    secondClick(button(CANCEL));
    expect(onClose).not.toHaveBeenCalled();

    await user.click(button(CANCEL));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("dois toques em menos de 500 ms em 'Voltar' não fecham; o toque depois de ler fecha", async () => {
    const user = await open();
    await toPreview(user);
    await tap(user, button(BACK));
    clock += 200;
    await tap(user, button(CANCEL));
    expect(onClose).not.toHaveBeenCalled();

    clock += 800;
    await tap(user, button(CANCEL));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["espaço", " "],
  ])("o teclado cancela sem espera, com %s", async (_, key) => {
    const user = await open();
    await toPreview(user);
    await tap(user, button(BACK));
    button(CANCEL).focus();
    await user.keyboard(key);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
