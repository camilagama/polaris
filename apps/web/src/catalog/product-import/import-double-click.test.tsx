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
import { importStepText } from "./import-frame";
import { importTemplateCsv } from "./import-model";
import { ProductImportDialog } from "./product-import-dialog";

const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const PREVIEW = { name: "Ver a prévia" };
const BACK = { name: "Voltar" };
const CANCEL = { name: "Cancelar" };
const IMPORT = { name: "Importar 1 produto" };
const ENTRY = { name: "Dar entrada em 1 produto" };

const namesExisting = vi.fn();
const listBalances = vi.fn();
const runImport = vi.fn();
const onClose = vi.fn();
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
    inventory: {
      listBalances: (input: unknown) => listBalances(input),
      receiveStock: vi.fn(),
    },
    product: { namesExisting: (input: unknown) => namesExisting(input) },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
// a run that never ends: what the test counts is that it was started
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: () => {
    runImport();
    return new Promise(() => undefined);
  },
}));

const ENTRY_OF_STOCK = {
  isDefaultVariant: true,
  movingAverageCost: "10.00",
  productId: "0199c2d0-0000-7000-8000-000000000001",
  productName: "Camiseta",
  productStatus: "active",
  quantity: 5,
  values: [],
  variantId: "0199c2d0-0000-7000-9000-000000000001",
  version: 1,
};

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

const MODES = [
  {
    csv: `${importTemplateCsv()}Boné\n`,
    holdRead(answer: Promise<void>) {
      namesExisting.mockReturnValueOnce(answer.then(() => ({ names: [] })));
    },
    mode: null,
    send: IMPORT,
    title: "produtos novos",
  },
  {
    csv: "Nome;Quantidade;Custo de cada unidade\nCamiseta;3;10,00\n",
    holdRead(answer: Promise<void>) {
      listBalances.mockReturnValueOnce(
        answer.then(() => ({ entries: [ENTRY_OF_STOCK], nextCursor: null }))
      );
    },
    mode: RECEIPT_MODE,
    send: ENTRY,
    title: "entrada de estoque",
  },
];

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
  namesExisting.mockReset().mockResolvedValue({ names: [] });
  listBalances
    .mockReset()
    .mockResolvedValue({ entries: [ENTRY_OF_STOCK], nextCursor: null });
  runImport.mockReset();
  onClose.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(MODES)("Importar planilha, $title", (flow) => {
  async function open() {
    const user = userEvent.setup({ delay: null });
    render(
      <ProductImportDialog
        categories={[]}
        finalFocus={keepFocus}
        onClose={onClose}
        onClosed={noop}
        onEntered={noop}
        onShowProducts={noop}
        open
      />
    );
    if (flow.mode) {
      await user.click(screen.getByRole("radio", { name: flow.mode }));
    }
    await user.upload(
      screen.getByLabelText("Escolher arquivo"),
      new File([flow.csv], "planilha.csv", { type: "text/csv" })
    );
    clock += 800;
    return user;
  }

  /** The entry is sent by the run of the receipts, which starts by reading the balances again: the step tells. */
  function sends() {
    if (flow.send === IMPORT) {
      return runImport.mock.calls.length;
    }
    return screen.queryByText(importStepText("running")) ? 1 : 0;
  }

  async function toPreview(user: User) {
    await user.click(button(PREVIEW));
    await inPreview();
    clock += 800;
  }

  it("um clique duplo do mouse em 'Ver a prévia' para na prévia; o clique seguinte envia", async () => {
    const user = await open();
    await user.click(button(PREVIEW));
    await inPreview();
    secondClick(button(flow.send));
    expect(sends()).toBe(0);
    expect(screen.getByText(importStepText("preview"))).toBeTruthy();

    await user.click(button(flow.send));
    expect(sends()).toBe(1);
  });

  it("dois toques em menos de 500 ms em 'Ver a prévia' param na prévia; o toque depois de ler envia", async () => {
    const user = await open();
    await tap(user, button(PREVIEW));
    await inPreview();
    clock += 200;
    await tap(user, button(flow.send));
    expect(sends()).toBe(0);

    clock += 800;
    await tap(user, button(flow.send));
    expect(sends()).toBe(1);
  });

  it("com a leitura demorada, o toque logo depois de a prévia aparecer não envia", async () => {
    const read = heldRead();
    flow.holdRead(read.answer);
    const user = await open();
    await tap(user, button(PREVIEW));
    clock += 3000;
    await act(async () => read.arrive());
    await inPreview();
    clock += 100;
    await tap(user, button(flow.send));
    expect(sends()).toBe(0);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["espaço", " "],
  ])("o teclado envia sem espera, com %s", async (_, key) => {
    const user = await open();
    await tap(user, button(PREVIEW));
    await inPreview();
    button(flow.send).focus();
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
