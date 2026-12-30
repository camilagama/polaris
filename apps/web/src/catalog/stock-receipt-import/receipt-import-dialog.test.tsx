// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_PICK_BUTTON_ID } from "../product-import/import-file-step";
import { importStepText } from "../product-import/import-frame";
import { ProductImportDialog } from "../product-import/product-import-dialog";
import {
  RECEIPT_INTRO,
  RECEIPT_RESEND_NOTE,
  RECEIPT_SAME_FILE_NOTE,
} from "./receipt-import-model";

const SALES_DAY = new Date("2026-12-19T15:00:00Z");
const HEADER = "Nome;Quantidade;Custo de cada unidade";
const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const PRODUCT_HINT = "CSV, até 500 linhas e 1 MB. O arquivo não é guardado.";
const RECEIPT_HINT =
  "CSV, até 500 linhas e 1 MB. O arquivo não é guardado: ele é lido neste aparelho e só as linhas aceitas são enviadas.";
const PRODUCT_MODE = /^Cadastrar produtos novos/;
const NOTHING_EXISTING_CHANGES = /Nada do que já existe muda/;
const GIVE_IT_BY_ESTOQUE = /dê a entrada pelo Estoque/;
const DAY_CHANGED =
  "O dia mudou desde a prévia. Leia o arquivo de novo para ver os saldos de hoje.";
const ONE_PRODUCT_BUTTON = /^Dar entrada em 1 produto$/;

interface Entry {
  isDefaultVariant: boolean;
  movingAverageCost: string;
  productId: string;
  productName: string;
  productStatus: "active";
  quantity: number;
  values: never[];
  variantId: string;
  version: number;
}

const store = {
  applied: new Set<string>(),
  calls: [] as { commandId: string; quantity: number }[],
  entry: {} as Entry,
};

const listBalances = vi.fn();
const receiveStock = vi.fn();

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
  orpcClient: {
    billing: { readPlan: vi.fn() },
    inventory: {
      listBalances: (input: unknown) => listBalances(input),
      receiveStock: (input: unknown) => receiveStock(input),
    },
    product: { namesExisting: vi.fn() },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
vi.mock("../product-import-send", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../product-import-send")>();
  return {
    ...actual,
    runImport: (
      run: Parameters<typeof actual.runImport>[0],
      options: Parameters<typeof actual.runImport>[1]
    ) =>
      actual.runImport(run, {
        ...options,
        now: () => 0,
        wait: () => Promise.resolve(),
      }),
  };
});

beforeEach(() => {
  vi.useFakeTimers({ now: SALES_DAY, toFake: ["Date"] });
  store.applied.clear();
  store.calls = [];
  store.entry = {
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
  listBalances.mockImplementation(() =>
    Promise.resolve({ entries: [{ ...store.entry }], nextCursor: null })
  );
  receiveStock.mockImplementation(
    (input: { commandId: string; quantity: number }) => {
      store.calls.push(input);
      const replayed = store.applied.has(input.commandId);
      if (!replayed) {
        store.applied.add(input.commandId);
        store.entry.quantity += input.quantity;
      }
      return Promise.resolve({ replayed });
    }
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const props = {
  categories: [],
  finalFocus: () => true,
  onClose: vi.fn(),
  onClosed: vi.fn(),
  onEntered: vi.fn(),
  onShowProducts: vi.fn(),
  open: true,
};

function dialog() {
  return <ProductImportDialog {...props} />;
}

function receiptFile(rows = "Camiseta;3;10,00\n"): File {
  return new File([`${HEADER}\n${rows}`], "reposicao.csv", {
    type: "text/csv",
  });
}

function radio(name: RegExp) {
  return screen.getByRole("radio", { name });
}

type User = ReturnType<typeof userEvent.setup>;

function pickDescription(): string[] {
  const ids = screen
    .getByRole("button", { name: "Escolher arquivo" })
    .getAttribute("aria-describedby");
  return (ids ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "");
}

async function chooseReceipts(user: User) {
  await user.click(screen.getByRole("radio", { name: RECEIPT_MODE }));
}

async function sendFile(user: User, file = receiptFile()) {
  await user.upload(screen.getByLabelText("Escolher arquivo"), file);
  await user.click(screen.getByRole("button", { name: "Ver a prévia" }));
  await screen.findByText(importStepText("preview"));
  await user.click(screen.getByRole("button", { name: ONE_PRODUCT_BUTTON }));
}

describe("the choice of the first step", () => {
  it("opens on products, with the text that says nothing of what exists changes", () => {
    render(dialog());
    expect(radio(PRODUCT_MODE).getAttribute("aria-checked")).toBe("true");
    expect(radio(RECEIPT_MODE).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(NOTHING_EXISTING_CHANGES)).toBeTruthy();
    expect(screen.queryByText(RECEIPT_INTRO)).toBeNull();
  });

  it("says in the entry that it adds to the stock, never that nothing of what exists changes", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);

    expect(radio(RECEIPT_MODE).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(RECEIPT_INTRO)).toBeTruthy();
    expect(screen.getByText(RECEIPT_RESEND_NOTE)).toBeTruthy();
    expect(screen.queryByText(NOTHING_EXISTING_CHANGES)).toBeNull();
    expect(document.getElementById(IMPORT_PICK_BUTTON_ID)).not.toBeNull();
  });

  it("says of the entry that the file is not kept and that only the accepted rows are sent, keeping the note of sending again", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);

    expect(screen.getByText(RECEIPT_HINT)).toBeTruthy();
    expect(pickDescription()).toContain(RECEIPT_HINT);
    expect(screen.getByText(RECEIPT_RESEND_NOTE)).toBeTruthy();
  });

  it("changes the line of the file with the choice, in both directions", async () => {
    const user = userEvent.setup();
    render(dialog());
    expect(pickDescription()).toContain(PRODUCT_HINT);

    await chooseReceipts(user);
    expect(pickDescription()).toContain(RECEIPT_HINT);
    expect(screen.queryByText(PRODUCT_HINT)).toBeNull();

    await user.click(screen.getByRole("radio", { name: PRODUCT_MODE }));
    expect(pickDescription()).toContain(PRODUCT_HINT);
    expect(screen.queryByText(RECEIPT_HINT)).toBeNull();
  });

  it("goes back to the text of products when products is chosen again", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);
    await user.click(screen.getByRole("radio", { name: PRODUCT_MODE }));

    expect(screen.getByText(NOTHING_EXISTING_CHANGES)).toBeTruthy();
    expect(screen.queryByText(RECEIPT_INTRO)).toBeNull();
  });
});

describe("an entry by spreadsheet", () => {
  it("shows the balance before and after in the preview and writes nothing until it is confirmed", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);
    await user.upload(screen.getByLabelText("Escolher arquivo"), receiptFile());
    await user.click(screen.getByRole("button", { name: "Ver a prévia" }));

    await screen.findByText(importStepText("preview"));
    expect(
      screen.getByText("Saldo agora 5. Entram 3. Saldo depois 8.")
    ).toBeTruthy();
    expect(receiveStock).not.toHaveBeenCalled();
  });

  it("refuses what the Estoque refuses, with the number of the line, and sends nothing for it", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);
    await user.upload(
      screen.getByLabelText("Escolher arquivo"),
      receiptFile("Camiseta;3;10,00\nFantasma;2;5,00\nCamiseta;1,5;10,00\n")
    );
    await user.click(screen.getByRole("button", { name: "Ver a prévia" }));

    await screen.findByText(importStepText("preview"));
    expect(screen.getByText("1 vai entrar")).toBeTruthy();
    expect(screen.getByText("2 com erro (não entram)")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Dar entrada em 1 produto" })
    );
    await screen.findByText(importStepText("result"));
    expect(store.calls).toHaveLength(1);
    expect(store.entry.quantity).toBe(8);
    expect(screen.getByText("Entrada em 1 produto.")).toBeTruthy();
    expect(screen.getByText("2 linhas não entraram.")).toBeTruthy();
    expect(
      screen.getByText(
        "Produto não encontrado: confira o nome. Se for novo, cadastre em Produtos já com o estoque"
      )
    ).toBeTruthy();
  });

  it("asks for a new reading when the day changes between the preview and the confirmation, and sends nothing", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);
    await user.upload(screen.getByLabelText("Escolher arquivo"), receiptFile());
    await user.click(screen.getByRole("button", { name: "Ver a prévia" }));
    await screen.findByText(importStepText("preview"));

    vi.setSystemTime(new Date("2026-12-20T15:00:00Z"));
    await user.click(screen.getByRole("button", { name: ONE_PRODUCT_BUTTON }));

    expect(await screen.findByText(DAY_CHANGED)).toBeTruthy();
    expect(screen.getByText(importStepText("file"))).toBeTruthy();
    expect(receiveStock).not.toHaveBeenCalled();
  });

  it("opens on products again after an entry was finished", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await chooseReceipts(user);
    await sendFile(user);
    await screen.findByText("Entrada em 1 produto.");
    await user.click(screen.getByRole("button", { name: "Concluir" }));
    rerender(<ProductImportDialog {...props} open={false} />);
    await waitFor(() => expect(props.onClosed).toHaveBeenCalled());
    rerender(dialog());

    expect(radio(PRODUCT_MODE).getAttribute("aria-checked")).toBe("true");
  });

  it("sends the same file twice on the same day and the second does not add again", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);
    await sendFile(user);

    await screen.findByText("Entrada em 1 produto.");
    expect(store.entry.quantity).toBe(8);

    await user.click(
      screen.getByRole("button", { name: "Dar entrada com outro arquivo" })
    );
    await sendFile(user);

    expect(
      await screen.findByText(
        "Nenhuma entrada nova: este arquivo já tinha entrado hoje."
      )
    ).toBeTruthy();
    expect(screen.getByText(GIVE_IT_BY_ESTOQUE)).toBeTruthy();
    expect(store.calls).toHaveLength(2);
    expect(store.calls[1]?.commandId).toBe(store.calls[0]?.commandId);
    expect(store.entry.quantity).toBe(8);
  });
});

function twoProducts() {
  const second = {
    ...store.entry,
    productId: "0199c2d0-0000-7000-8000-000000000002",
    productName: "Calça",
    variantId: "0199c2d0-0000-7000-9000-000000000002",
  };
  listBalances.mockImplementation(() =>
    Promise.resolve({
      entries: [{ ...store.entry }, second],
      nextCursor: null,
    })
  );
}

const STOPPED_AS_PRODUCTS = /Importação parada|produtos? entr/i;
const ONE_NOT_CONFIRMED = /1 linha não foi confirmada/;
const TWO_ROWS = "Camiseta;3;10,00\nCalça;2;10,00\n";
const TWO_PRODUCTS_BUTTON = /^Dar entrada em 2 produtos$/;

async function sendTwoRows(user: User) {
  await user.upload(
    screen.getByLabelText("Escolher arquivo"),
    receiptFile(TWO_ROWS)
  );
  await user.click(screen.getByRole("button", { name: "Ver a prévia" }));
  await screen.findByText(importStepText("preview"));
  await user.click(screen.getByRole("button", { name: TWO_PRODUCTS_BUTTON }));
}

describe("the words of a run in the entry", () => {
  it("says the stop of an entry in rows, never in products that entered, and the same file is safe after a row not confirmed", async () => {
    const user = userEvent.setup();
    twoProducts();
    const gate: { release: (() => void) | null } = { release: null };
    receiveStock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          gate.release = () => resolve({ replayed: false });
        })
    );
    render(dialog());
    await chooseReceipts(user);
    await sendTwoRows(user);

    const stop = await screen.findByRole("button", {
      name: "Parar depois desta linha",
    });
    await user.click(stop);
    await waitFor(() => expect(gate.release).not.toBeNull());
    gate.release?.();

    expect(
      await screen.findByText(
        "Entrada parada. 1 produto já teve entrada; 1 falta."
      )
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(STOPPED_AS_PRODUCTS);

    receiveStock.mockImplementation(() => Promise.reject(new Error("rede")));
    await user.click(
      screen.getByRole("button", { name: "Continuar de onde parou" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Pular a linha 3" })
    );

    expect(await screen.findByText(ONE_NOT_CONFIRMED)).toBeTruthy();
    expect(screen.getByText(RECEIPT_SAME_FILE_NOTE)).toBeTruthy();
  });
});
