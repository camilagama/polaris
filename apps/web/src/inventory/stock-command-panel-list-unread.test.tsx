// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

const rpc = vi.hoisted(() => ({
  getBalance: vi.fn(),
  inventoryCount: vi.fn(),
}));

const model = vi.hoisted(() => ({ markListRead: vi.fn() }));

vi.mock("./stock-command-model", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./stock-command-model")>();
  model.markListRead.mockImplementation(actual.markListRead);
  return { ...actual, markListRead: model.markListRead };
});
vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: rpc } }));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));

const target: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "0199c2d0-0000-7000-8000-00000000b001",
  variantText: "Azul / M",
  version: 3,
};

const LIST_UPDATED = /Atualizamos a lista/;
const noop = () => undefined;

afterEach(() => {
  cleanup();
  rpc.getBalance.mockReset();
  rpc.inventoryCount.mockReset();
  model.markListRead.mockClear();
});

const cases = [
  {
    reason: "inventory_variant_not_found",
    refusal: "Esta variante não existe mais nesta loja.",
    title: "a variante que não existe mais",
  },
  {
    reason: "product_deleted",
    refusal:
      "O produto desta variante foi removido; o estoque não pode mais ser alterado.",
    title: "o produto removido",
  },
] as const;

function deferred() {
  let settle: (read: boolean) => void = noop;
  const promise = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

function open(
  onReloadList: () => Promise<boolean> | undefined = () => undefined
) {
  const view = render(
    <StockCommandPanel
      action="count"
      onBalance={noop}
      onClose={noop}
      onReloadList={onReloadList}
      organizationId="0199c2d0-0000-7000-8000-00000000a001"
      standalone={false}
      target={target}
      today="2026-11-03"
    />
  );
  fireEvent.change(screen.getByLabelText("Quantidade contada"), {
    target: { value: "40" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar contagem" }));
  return view;
}

const flush = () =>
  act(async () => {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  });

describe.each(cases)("$title", ({ reason, refusal }) => {
  it("com a releitura que falha, fica só a primeira parte", async () => {
    rpc.inventoryCount.mockRejectedValue({
      code: "CONFLICT",
      data: { reason },
    });
    const reload = vi.fn(() => Promise.resolve(false));
    open(reload);

    await flush();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(screen.getByText(refusal)).toBeTruthy();
    expect(screen.queryByText(LIST_UPDATED)).toBeNull();
  });

  it("com a releitura boa, a frase completa aparece", async () => {
    rpc.inventoryCount.mockRejectedValue({
      code: "CONFLICT",
      data: { reason },
    });
    open(() => Promise.resolve(true));

    await flush();

    expect(screen.getByText(`${refusal} Atualizamos a lista.`)).toBeTruthy();
    expect(model.markListRead).toHaveBeenCalledTimes(1);
  });

  it("enquanto a releitura corre, a recusa já está na tela e não diz que atualizou", async () => {
    rpc.inventoryCount.mockRejectedValue({
      code: "CONFLICT",
      data: { reason },
    });
    const read = deferred();
    open(() => read.promise);

    await flush();
    expect(screen.getByText(refusal)).toBeTruthy();
    expect(screen.queryByText(LIST_UPDATED)).toBeNull();

    read.settle(true);
    await flush();
    expect(screen.getByText(`${refusal} Atualizamos a lista.`)).toBeTruthy();
  });

  it("painel fechado antes da releitura terminar: nada é dito", async () => {
    rpc.inventoryCount.mockRejectedValue({
      code: "CONFLICT",
      data: { reason },
    });
    const read = deferred();
    const view = open(() => read.promise);
    await flush();

    view.unmount();
    read.settle(true);
    await flush();

    expect(screen.queryByText(LIST_UPDATED)).toBeNull();
    expect(model.markListRead).not.toHaveBeenCalled();
  });
});
