// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const cancelSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { cancel: (input: unknown) => cancelSale(input) } },
}));

const { SaleCancelPanel } = await import("./sale-cancel-panel");

const noop = () => undefined;
const REASON_FIELD = /Motivo/;

afterEach(() => {
  cleanup();
  cancelSale.mockReset();
});

describe("o balão do (i) aberto enquanto o cancelamento é enviado", () => {
  it("fica fora do diálogo com o foco, e a falha que chega leva o foco ao aviso", async () => {
    const user = userEvent.setup();
    let fail: (error: Error) => void = noop;
    cancelSale.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      })
    );
    render(
      <SaleCancelPanel
        finalFocus={undefined}
        onClose={noop}
        onSaleChanged={noop}
        open
        organizationId="loja-a"
        saleId="00000000-0000-4000-8000-000000000071"
        saleItemCount={2}
      />
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Cancelar venda",
    });
    await user.click(
      await screen.findByRole("combobox", { name: REASON_FIELD })
    );
    await user.click(
      await screen.findByRole("option", { name: "Erro de lançamento" })
    );
    await user.click(
      screen.getByRole("button", { name: "Revisar cancelamento" })
    );
    await user.click(
      screen.getByRole("button", { name: "Confirmar cancelamento" })
    );

    await user.click(
      screen.getByRole("button", { name: "Sobre Cancelar venda" })
    );
    await waitFor(() => {
      const active = document.activeElement;
      expect(active?.getAttribute("data-slot")).toBe("popover-content");
      expect(dialog.contains(active)).toBe(false);
    });
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => {
      fail(new TypeError("network"));
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("alert"))
    );
  });
});
