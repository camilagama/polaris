// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HideValuesButton } from "../ui/hidden-values";
import { StockCommandPanel } from "./stock-command-panel";
import type { StockTarget } from "./stock-target";

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: {} } }));

afterEach(cleanup);

const COST_LABEL = /^Custo de cada unidade/;

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 4,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

const noop = () => undefined;

function openReceipt({ standalone = false } = {}) {
  render(
    <>
      <HideValuesButton />
      <StockCommandPanel
        action="receive"
        onBalance={noop}
        onClose={noop}
        onReloadList={noop}
        organizationId="org-1"
        standalone={standalone}
        target={target}
        today="2026-11-03"
      />
    </>
  );
}

function type(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

function reviewRows() {
  const summary = screen.getByRole("region", { name: "Resumo da revisão" });
  return within(summary)
    .getAllByRole("term")
    .map((term) => [
      term.textContent,
      (term.nextElementSibling?.textContent ?? "").replaceAll("\u00a0", " "),
    ]);
}

const shownValue = (label: string) =>
  reviewRows().find(([term]) => term === label)?.[1];

describe("the total of the receipt in the review panel", () => {
  it("follows the quantity after going back and reviewing again", () => {
    openReceipt();
    type("Quantidade recebida", "10");
    type(COST_LABEL, "12,00");
    click("Revisar");
    expect(shownValue("Total da entrada")).toBe("R$ 120,00");

    click("Voltar");
    type("Quantidade recebida", "1");
    click("Revisar");
    expect(shownValue("Total da entrada")).toBeUndefined();

    click("Voltar");
    type("Quantidade recebida", "3");
    click("Revisar");
    expect(shownValue("Total da entrada")).toBe("R$ 36,00");
  });

  it("shows on the panel opened on its own, as the sale's stock entry does", () => {
    openReceipt({ standalone: true });
    type("Quantidade recebida", "10");
    type(COST_LABEL, "12,00");
    click("Revisar");
    expect(shownValue("Total da entrada")).toBe("R$ 120,00");
  });

  it("lets an amount too long for the line wrap instead of clipping it", () => {
    openReceipt();
    type("Quantidade recebida", "1000000");
    type(COST_LABEL, "999999999999999999,99");
    click("Revisar");
    const total = screen.getByText("R$ 999.999.999.999.999.999.990.000,00");
    expect(total.classList.contains("whitespace-normal")).toBe(true);
    expect(total.classList.contains("whitespace-nowrap")).toBe(false);
  });

  it("is hidden with the other amounts by Esconder valores", () => {
    openReceipt();
    type("Quantidade recebida", "10");
    type(COST_LABEL, "12,00");
    click("Revisar");
    click("Esconder valores");

    for (const label of ["Custo unitário", "Total da entrada"]) {
      expect(shownValue(label)).toContain("R$ ••••");
      expect(shownValue(label)).toContain("valor escondido");
      expect(shownValue(label)).not.toContain(",00");
    }

    click("Esconder valores");
    expect(shownValue("Total da entrada")).toBe("R$ 120,00");
  });
});
