// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importStepText } from "../product-import/import-frame";
import { ProductImportDialog } from "../product-import/product-import-dialog";

const SALES_DAY = new Date("2026-12-19T15:00:00Z");
const HEADER = "Nome;Quantidade;Custo de cada unidade";
const RECEIPT_MODE = /^Dar entrada em produtos que já existem/;
const SECOND_PAGE_CURSOR = "p2";
const EVERY_VARIANT = { organizationId: "org-a", productStatus: "all" };

function entry(name: string, quantity: number, n: number) {
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-00000000000${n}`,
    productName: name,
    productStatus: "active" as const,
    quantity,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-00000000000${n}`,
    version: 1,
  };
}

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

beforeEach(() => {
  vi.useFakeTimers({ now: SALES_DAY, toFake: ["Date"] });
  listBalances.mockImplementation((input: { cursor?: string }) =>
    Promise.resolve(
      input.cursor === SECOND_PAGE_CURSOR
        ? { entries: [entry("Camiseta", 5, 2)], nextCursor: null }
        : {
            entries: [entry("Calça", 7, 1)],
            nextCursor: SECOND_PAGE_CURSOR,
          }
    )
  );
  receiveStock.mockResolvedValue({ replayed: false });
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

describe("an entry by spreadsheet when the balances take two pages", () => {
  it("finds a product that is on the second page and writes nothing until it is confirmed", async () => {
    const user = userEvent.setup();
    render(<ProductImportDialog {...props} />);
    await user.click(screen.getByRole("radio", { name: RECEIPT_MODE }));
    await user.upload(
      screen.getByLabelText("Escolher arquivo"),
      new File([`${HEADER}\nCamiseta;3;10,00\n`], "reposicao.csv", {
        type: "text/csv",
      })
    );
    await user.click(screen.getByRole("button", { name: "Ver a prévia" }));

    await screen.findByText(importStepText("preview"));
    expect(
      screen.getByText("Saldo agora 5. Entram 3. Saldo depois 8.")
    ).toBeTruthy();
    expect(
      screen.queryByText(
        "Produto não encontrado: confira o nome. Se for novo, cadastre em Produtos já com o estoque"
      )
    ).toBeNull();
    expect(listBalances).toHaveBeenCalledTimes(2);
    expect(listBalances.mock.calls[0]?.[0]).not.toHaveProperty("cursor");
    expect(listBalances.mock.calls[0]?.[0]).toMatchObject(EVERY_VARIANT);
    expect(listBalances.mock.calls[1]?.[0]).toMatchObject({
      ...EVERY_VARIANT,
      cursor: SECOND_PAGE_CURSOR,
    });
    expect(receiveStock).not.toHaveBeenCalled();
  });
});
