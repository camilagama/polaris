// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaleActionsMenu } from "./sale-actions-menu";

const BLOCKED = "Esta venda já tem devoluções.";

afterEach(cleanup);

describe("Cancelar venda sem conexão numa venda com devolução", () => {
  it("diz o motivo da venda, e não que falta conexão: conectar não liberaria o cancelamento", async () => {
    render(
      <SaleActionsMenu
        offer={{
          cancel: false,
          cancelBlockedReason: BLOCKED,
          choose: null,
          linking: false,
          remove: false,
          return: true,
        }}
        onAction={vi.fn()}
        online={false}
        triggerRef={null}
      />
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Ações" }));

    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual([
      "Registrar devoluçãoPrecisa de conexão",
      `Cancelar venda${BLOCKED}`,
    ]);
  });
});
