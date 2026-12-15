// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: {} } }));

afterEach(cleanup);

const NO_COST: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

const BLOCK = "Antes de receber, informe o custo das unidades que você já tem.";
const BUTTON = {
  name: "Informar custo de Camiseta Polaris, Azul / M",
};

const noop = () => undefined;

function open(
  action: "cost" | "receive" | "write_off",
  from: StockTarget,
  onInformCost?: (target: StockTarget) => void
) {
  render(
    <StockCommandPanel
      action={action}
      onBalance={noop}
      onClose={noop}
      onInformCost={onInformCost}
      onReloadList={noop}
      organizationId="org-1"
      standalone={false}
      target={from}
      today="2026-11-03"
    />
  );
}

describe("receber numa variante cujo custo das unidades que já existem não se sabe", () => {
  it("o aviso diz o que falta e o botão Informar custo, dentro dele, chama a tela de custo com a variante", () => {
    const onInformCost = vi.fn();
    open("receive", NO_COST, onInformCost);
    const note = screen.getByRole("note");
    expect(note.textContent).toContain(BLOCK);
    const button = screen.getByRole("button", BUTTON);
    expect(note.contains(button)).toBe(true);
    expect(onInformCost).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onInformCost).toHaveBeenCalledTimes(1);
    expect(onInformCost).toHaveBeenCalledWith(NO_COST);
  });

  it("sem quem abra a tela de custo, o aviso fica e o botão não é oferecido", () => {
    open("receive", NO_COST);
    expect(screen.getByRole("note").textContent).toContain(BLOCK);
    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });

  it("com o custo conhecido não há aviso nem botão", () => {
    open(
      "receive",
      { ...NO_COST, movingAverageCost: "12.000000" },
      () => undefined
    );
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });

  it("sem saldo não há custo a informar: nenhum aviso nem botão", () => {
    open("receive", { ...NO_COST, quantity: 0 }, () => undefined);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });

  it("o aviso de saldo 0 da baixa não oferece Informar custo", () => {
    open("write_off", { ...NO_COST, quantity: 0 }, () => undefined);
    expect(screen.getByRole("note").textContent).toContain(
      "Não há saldo para baixar"
    );
    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });

  it("o aviso de que a variante já tem custo, no painel Informar custo, não oferece o botão de novo", () => {
    open(
      "cost",
      { ...NO_COST, movingAverageCost: "12.000000" },
      () => undefined
    );
    expect(screen.getByRole("note").textContent).toContain(
      "Esta variante já tem custo"
    );
    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });
});
