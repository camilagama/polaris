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
import { navigateInApp } from "../../app-shell/address";
import { importStepText } from "../product-import/import-frame";
import { ProductImportDialog } from "../product-import/product-import-dialog";

const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const SEE_RESULT = { name: "Ver o resultado" };
const ANOTHER = { name: "Dar entrada com outro arquivo" };
const CLOSE = { name: "Concluir" };
const STOCK = { name: "Ver o estoque" };

const onClose = vi.fn();
let clock = 0;
const noop = () => undefined;
const keepFocus = () => true;

vi.mock("../../app-shell/address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/address")>()),
  navigateInApp: vi.fn(),
}));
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
      listBalances: () =>
        Promise.resolve({
          entries: [
            {
              isDefaultVariant: true,
              movingAverageCost: "10.00",
              productId: "0199c2d0-0000-7000-8000-000000000001",
              productName: "Camiseta",
              productStatus: "active",
              quantity: 5,
              values: [],
              variantId: "0199c2d0-0000-7000-9000-000000000001",
              version: 1,
            },
          ],
          nextCursor: null,
        }),
      receiveStock: vi.fn(),
    },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
// a run that pauses at once, with its row not sent: the footer then has "Ver o resultado", and "Ver o estoque" comes
// with the result only when something may have entered
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (run: {
    rows: ReadonlyArray<{ rowNumber: number }>;
    results: Map<number, { rowNumber: number; status: string }>;
    nextIndex: number;
  }) => {
    const [first] = run.rows;
    if (first) {
      run.results.set(first.rowNumber, {
        rowNumber: first.rowNumber,
        status: "received",
      });
      run.nextIndex = 1;
    }
    return Promise.resolve({ kind: "rate_limited" });
  },
}));

type User = ReturnType<typeof userEvent.setup>;

const button = (name: { name: string }) => screen.getByRole("button", name);
const stockLink = () => screen.getByRole("link", STOCK);

/** A finger on the button, as Android Chrome reports it: every tap is a click of its own (`detail` 1). */
const tap = (user: User, target: Element) =>
  user.pointer({ keys: "[TouchA]", target });

/** The second click of a double click of the mouse; `false` when the click's own action was held back. */
function secondClick(target: Element) {
  fireEvent.pointerDown(target, { pointerType: "mouse" });
  return fireEvent.click(target, { detail: 2 });
}

const onStep = (kind: "file" | "result") =>
  screen.queryByText(importStepText(kind)) !== null;

const failedList = () =>
  screen.queryByRole("table", { name: "Linhas que não entraram" });

async function toPaused() {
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
  await user.click(screen.getByRole("radio", { name: RECEIPT_MODE }));
  await user.upload(
    screen.getByLabelText("Escolher arquivo"),
    new File(
      [
        "Nome;Quantidade;Custo de cada unidade\nCamiseta;3;10,00\nNada;1;10,00\n",
      ],
      "planilha.csv",
      { type: "text/csv" }
    )
  );
  clock += 800;
  await user.click(button({ name: "Ver a prévia" }));
  await screen.findByText(importStepText("preview"));
  clock += 800;
  await user.click(button({ name: "Dar entrada em 1 produto" }));
  await screen.findByRole("button", SEE_RESULT);
  clock += 800;
  return user;
}

const ACTIONS = [
  { acted: () => (onStep("file") ? 1 : 0), name: ANOTHER },
  { acted: () => onClose.mock.calls.length, name: CLOSE },
];

function expectStillReading() {
  expect(onStep("result")).toBe(true);
  expect(failedList()).not.toBeNull();
}

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  onClose.mockReset();
  vi.mocked(navigateInApp).mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(ACTIONS)(
  "Entrada de estoque, o clique duplo em 'Ver o resultado' não aciona $name.name",
  ({ acted, name }) => {
    it("com o mouse, fica no resultado; o clique seguinte age uma vez", async () => {
      const user = await toPaused();
      await user.click(button(SEE_RESULT));
      secondClick(button(name));
      expect(acted()).toBe(0);
      expectStillReading();

      await user.click(button(name));
      expect(acted()).toBe(1);
    });

    it("com dois toques em menos de 500 ms, fica no resultado; o toque depois de ler age uma vez", async () => {
      const user = await toPaused();
      await tap(user, button(SEE_RESULT));
      clock += 200;
      await tap(user, button(name));
      expect(acted()).toBe(0);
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

describe("Entrada de estoque, o clique duplo em 'Ver o resultado' não sai para o Estoque", () => {
  const left = async () => {
    await waitFor(() => expect(navigateInApp).toHaveBeenCalled());
    expect(navigateInApp).toHaveBeenCalledExactlyOnceWith("/inventory");
    expect(onClose).toHaveBeenCalledTimes(1);
  };

  it("com o mouse, nem a janela fecha nem o navegador segue o link; o clique seguinte sai uma vez", async () => {
    const user = await toPaused();
    await user.click(button(SEE_RESULT));
    expect(secondClick(stockLink())).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expectStillReading();

    await user.click(stockLink());
    await left();
  });

  it("com dois toques em menos de 500 ms, fica no resultado; o toque depois de ler sai uma vez", async () => {
    const user = await toPaused();
    await tap(user, button(SEE_RESULT));
    clock += 200;
    await tap(user, stockLink());
    expect(onClose).not.toHaveBeenCalled();
    expectStillReading();

    clock += 800;
    await tap(user, stockLink());
    await left();
  });

  it("o teclado sai sem espera, com Enter", async () => {
    const user = await toPaused();
    await tap(user, button(SEE_RESULT));
    stockLink().focus();
    await user.keyboard("{Enter}");
    await left();
  });

  it.each([
    ["Ctrl+clique", "click", { ctrlKey: true, detail: 2 }],
    ["Cmd+clique", "click", { detail: 2, metaKey: true }],
    ["o botão do meio", "auxclick", { button: 1, detail: 2 }],
  ])(
    "%s, mesmo como segundo clique, segue com o navegador para outra aba e a janela fica",
    async (_, type, init) => {
      const user = await toPaused();
      await user.click(button(SEE_RESULT));
      const link = stockLink();

      fireEvent.pointerDown(link, { pointerType: "mouse" });
      const notPrevented = fireEvent(
        link,
        new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
      );

      expect(notPrevented).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      expect(navigateInApp).not.toHaveBeenCalled();
      expectStillReading();
    }
  );
});
