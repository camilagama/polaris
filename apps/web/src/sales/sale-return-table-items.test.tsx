// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReturnTableRow } from "./sale-return-model";

vi.mock("../lib/orpc", () => ({ orpcClient: { sale: { return: vi.fn() } } }));

const { SaleReturnPanel } = await import("./sale-return-panel");

// the whole dialog mounts here: on a busy machine it takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const RETURNED_FIELDS = /^Devolver agora/;
const noop = () => undefined;

function row(
  position: number,
  label: string,
  quantities: { available: number; sold: number }
): ReturnTableRow {
  const gone = quantities.sold - quantities.available;
  return {
    ...quantities,
    label,
    position,
    restocked: gone,
    returned: gone,
  };
}

const MUG = row(0, "Caneca", { available: 3, sold: 3 });
const SHIRT = row(1, "Camiseta", { available: 2, sold: 5 });

function renderPanel(rows: readonly ReturnTableRow[]) {
  render(
    <SaleReturnPanel
      finalFocus={undefined}
      onClose={noop}
      onSaleChanged={noop}
      open
      organizationId="loja-a"
      paymentParts={1}
      rows={rows}
      saleId="00000000-0000-4000-8000-000000000071"
    />
  );
}

const returnedField = (item: ReturnTableRow) =>
  screen.getByRole("textbox", {
    name: `Devolver agora: ${item.label} (até ${item.available})`,
  }) as HTMLInputElement;

const restockedField = (item: ReturnTableRow) =>
  screen.getByRole("textbox", {
    name: `Volta ao estoque: ${item.label}`,
  }) as HTMLInputElement;

const button = (name: string) => screen.getByRole("button", { name });

const type = (field: HTMLInputElement, value: string) =>
  fireEvent.change(field, { target: { value } });

const review = () => fireEvent.click(button("Revisar devolução"));

/** What the screen reader reads after the name of the field. */
const description = (field: HTMLInputElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();

afterEach(cleanup);

describe("a devolução com mais de um item", () => {
  it("o que se digita no segundo item fica nele", () => {
    renderPanel([MUG, SHIRT]);

    type(returnedField(SHIRT), "1");

    expect(returnedField(SHIRT).value).toBe("1");
    expect(returnedField(MUG).value).toBe("");

    type(restockedField(SHIRT), "0");

    expect(restockedField(SHIRT).value).toBe("0");
    expect(restockedField(MUG).value).toBe("");
  });

  it("um item que já voltou todo não tem campos, e o seguinte continua com os dele", () => {
    const done = row(0, "Caneca", { available: 0, sold: 3 });
    renderPanel([done, SHIRT]);

    expect(screen.getAllByRole("textbox", { name: RETURNED_FIELDS })).toHaveLength(
      1
    );
    type(returnedField(SHIRT), "2");

    expect(returnedField(SHIRT).value).toBe("2");
  });

  it("o erro da quantidade sai no item errado, não no primeiro", () => {
    renderPanel([MUG, SHIRT]);
    type(returnedField(SHIRT), "9");

    review();

    expect(returnedField(SHIRT).getAttribute("aria-invalid")).toBe("true");
    expect(description(returnedField(SHIRT))).toBe(
      "Informe de 1 a 2, sem vírgula."
    );
    expect(returnedField(MUG).getAttribute("aria-invalid")).toBeNull();
  });

  it("voltar ao estoque mais do que o devolvido é dito no campo Volta ao estoque", () => {
    renderPanel([MUG]);
    type(returnedField(MUG), "1");
    type(restockedField(MUG), "2");

    review();

    expect(restockedField(MUG).getAttribute("aria-invalid")).toBe("true");
    expect(description(restockedField(MUG))).toBe(
      "Informe de 0 até o devolvido, sem vírgula."
    );
  });
});

describe("os botões − e + da devolução", () => {
  it("+ para no que ainda dá para devolver, não no que foi vendido", () => {
    renderPanel([SHIRT]);
    type(returnedField(SHIRT), "2");
    const more = button("Mais uma unidade em Devolver agora: Camiseta");

    fireEvent.click(more);

    expect(more.getAttribute("aria-disabled")).toBe("true");
    expect(returnedField(SHIRT).value).toBe("2");
  });

  it("+ do Volta ao estoque para no devolvido agora, não no disponível", () => {
    renderPanel([MUG]);
    type(returnedField(MUG), "1");
    const more = button("Mais uma unidade em Volta ao estoque: Caneca");

    fireEvent.click(more);

    expect(more.getAttribute("aria-disabled")).toBe("true");
    expect(restockedField(MUG).value).toBe("1");
  });

  it("− do Devolver agora tira uma unidade", () => {
    renderPanel([MUG]);
    type(returnedField(MUG), "2");

    fireEvent.click(button("Menos uma unidade em Devolver agora: Caneca"));

    expect(returnedField(MUG).value).toBe("1");
  });

  it("cada campo mostra o próprio número, e + do Volta ao estoque soma um ao dele", () => {
    renderPanel([MUG]);
    type(returnedField(MUG), "2");
    type(restockedField(MUG), "0");

    expect(returnedField(MUG).value).toBe("2");
    expect(restockedField(MUG).value).toBe("0");

    fireEvent.click(button("Mais uma unidade em Volta ao estoque: Caneca"));

    expect(restockedField(MUG).value).toBe("1");
    expect(returnedField(MUG).value).toBe("2");
  });
});
