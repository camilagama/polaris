// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleCancelPanel } = await import("./sale-cancel-panel");

const NOOP = () => undefined;
const SALE_ID = "00000000-0000-4000-8000-000000000072";
const REASON_FIELD = { name: /Motivo/ };
const NOTE_FIELD = { name: /Observação/ };
const NO_REASON_OPTION = { name: "Sem motivo informado" };
const A_REASON = "Erro de lançamento";
const OTHER_REASON = "Outro";
const REVIEW_BUTTON = { name: "Revisar cancelamento" };
const NOTE_REQUIRED_ERROR = "Descreva o motivo em “Outro”.";

async function openPanel() {
  render(
    <SaleCancelPanel
      finalFocus={undefined}
      onClose={NOOP}
      onSaleChanged={NOOP}
      open
      organizationId="loja-a"
      saleId={SALE_ID}
      saleItemCount={2}
    />
  );
  await screen.findByRole("dialog", { name: "Cancelar venda" });
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

async function openReasons(user: User) {
  await user.click(screen.getByRole("combobox", REASON_FIELD));
  await screen.findByRole("listbox");
}

async function choose(user: User, reason: string) {
  await openReasons(user);
  await user.click(screen.getByRole("option", { name: reason }));
}

const descriptionOf = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

afterEach(cleanup);

describe("o motivo do cancelamento", () => {
  it("marca 'Sem motivo informado' como a escolha da lista antes de qualquer outra", async () => {
    const user = await openPanel();
    await openReasons(user);

    expect(
      screen.getByRole("option", NO_REASON_OPTION).getAttribute("aria-selected")
    ).toBe("true");
  });

  it("aceita uma observação de várias palavras, com os espaços digitados", async () => {
    const user = await openPanel();
    await choose(user, A_REASON);
    const note = screen.getByRole<HTMLTextAreaElement>("textbox", NOTE_FIELD);
    await user.type(note, "Cliente desistiu da compra");

    expect(note.value).toBe("Cliente desistiu da compra");
  });

  it("não anuncia a observação como inválida quando não há erro", async () => {
    const user = await openPanel();
    await choose(user, A_REASON);

    expect(
      screen.getByRole("textbox", NOTE_FIELD).getAttribute("aria-invalid")
    ).not.toBe("true");
  });

  it("põe o erro da observação obrigatória nela, e não no motivo", async () => {
    const user = await openPanel();
    await choose(user, OTHER_REASON);
    await user.click(screen.getByRole("button", REVIEW_BUTTON));

    const note = screen.getByRole("textbox", NOTE_FIELD);
    expect(note.getAttribute("aria-invalid")).toBe("true");
    expect(descriptionOf(note)).toContain(NOTE_REQUIRED_ERROR);
    const reason = screen.getByRole("combobox", REASON_FIELD);
    expect(reason.getAttribute("aria-invalid")).not.toBe("true");
    expect(descriptionOf(reason)).not.toContain(NOTE_REQUIRED_ERROR);
    expect(screen.getAllByText(NOTE_REQUIRED_ERROR)).toHaveLength(1);
  });
});
