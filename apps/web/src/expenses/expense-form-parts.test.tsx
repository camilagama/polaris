// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExpenseFormFooter, selectableCategories } from "./expense-form-parts";

function makeCategory(
  id: string,
  status: "active" | "archived"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-11-01T00:00:00.000Z" : null,
    groupKey: "operational",
    id,
    name: id,
    status,
    systemKey: null,
  } as ExpenseCategoryReadModel;
}

const CATEGORIES = [
  makeCategory("frete", "active"),
  makeCategory("software", "archived"),
  makeCategory("embalagem", "archived"),
];

afterEach(cleanup);

describe("selectableCategories", () => {
  it("drops the archived categories the item does not have", () => {
    expect(
      selectableCategories(CATEGORIES, undefined).map(({ id }) => id)
    ).toEqual(["frete"]);
  });

  it("keeps the archived category the edited item already has", () => {
    expect(
      selectableCategories(CATEGORIES, "software").map(({ id }) => id)
    ).toEqual(["frete", "software"]);
  });

  it("keeps the active ones when the item has another category", () => {
    expect(
      selectableCategories(CATEGORIES, "embalagem").map(({ id }) => id)
    ).toEqual(["frete", "embalagem"]);
  });
});

describe("ExpenseFormFooter", () => {
  it("shows both buttons enabled and no connection reason while online", () => {
    render(
      <ExpenseFormFooter disabled={false} onCancel={vi.fn()} online>
        Salvar
      </ExpenseFormFooter>
    );
    const cancel = screen.getByRole("button", { name: "Cancelar" });
    const submit = screen.getByRole("button", { name: "Salvar" });
    expect(cancel.hasAttribute("disabled")).toBe(false);
    expect(submit.hasAttribute("disabled")).toBe(false);
    expect(submit.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText("Sem conexão.")).toBeNull();
  });

  it("turns both buttons off with disabled", () => {
    render(
      <ExpenseFormFooter disabled onCancel={vi.fn()} online>
        Salvar
      </ExpenseFormFooter>
    );
    expect(
      screen.getByRole("button", { name: "Cancelar" }).hasAttribute("disabled")
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Salvar" }).hasAttribute("disabled")
    ).toBe(true);
  });

  it("points the submit button at the connection reason without online", () => {
    render(
      <ExpenseFormFooter disabled={false} onCancel={vi.fn()} online={false}>
        Salvar
      </ExpenseFormFooter>
    );
    const submit = screen.getByRole("button", { name: "Salvar" });
    const reasonId = submit.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(reasonId ?? "")).not.toBeNull();
    expect(screen.getByText("Sem conexão.")).toBeTruthy();
  });

  it("calls onCancel from the Cancel button", async () => {
    const onCancel = vi.fn();
    render(
      <ExpenseFormFooter disabled={false} onCancel={onCancel} online>
        Salvar
      </ExpenseFormFooter>
    );
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
