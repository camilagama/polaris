// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaleActionsMenu, type SaleActionsOffer } from "./sale-actions-menu";

const NOTHING: SaleActionsOffer = {
  cancel: false,
  cancelBlockedReason: null,
  choose: null,
  linking: false,
  remove: false,
  return: false,
};

async function openMenuOf(offer: SaleActionsOffer) {
  render(
    <SaleActionsMenu
      offer={offer}
      onAction={vi.fn()}
      online
      triggerRef={null}
    />
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Ações" }));
  const menu = screen.getByRole("menu");
  return [
    ...menu.querySelectorAll('[role="menuitem"], [role="separator"]'),
  ].map((node) =>
    node.getAttribute("role") === "separator" ? "---" : node.textContent
  );
}

const BLOCKED = "Esta venda já tem devoluções.";
const BLOCKED_ITEM = `Cancelar venda${BLOCKED}`;

afterEach(cleanup);

describe("the separator before the cancellation in the Ações menu", () => {
  it("is drawn when the only item before it is Associar cliente", async () => {
    expect(
      await openMenuOf({ ...NOTHING, cancel: true, choose: "assign" })
    ).toEqual(["Associar cliente", "---", "Cancelar venda"]);
  });

  it("is drawn when the only item before it is Remover cliente", async () => {
    expect(
      await openMenuOf({ ...NOTHING, cancel: true, remove: true })
    ).toEqual(["Remover cliente", "---", "Cancelar venda"]);
  });

  it("is drawn when the only item before it is Registrar devolução", async () => {
    expect(
      await openMenuOf({ ...NOTHING, cancel: true, return: true })
    ).toEqual(["Registrar devolução", "---", "Cancelar venda"]);
  });

  it("is drawn before a cancellation that is off with its reason", async () => {
    expect(
      await openMenuOf({
        ...NOTHING,
        cancelBlockedReason: BLOCKED,
        return: true,
      })
    ).toEqual(["Registrar devolução", "---", BLOCKED_ITEM]);
  });

  it("is not drawn when nothing comes before the cancellation that is off", async () => {
    expect(
      await openMenuOf({ ...NOTHING, cancelBlockedReason: BLOCKED })
    ).toEqual([BLOCKED_ITEM]);
  });

  it("is not drawn when there is no cancellation to separate", async () => {
    expect(await openMenuOf({ ...NOTHING, return: true })).toEqual([
      "Registrar devolução",
    ]);
  });
});
