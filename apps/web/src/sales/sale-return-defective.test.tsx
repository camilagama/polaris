// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { return: (input: unknown) => returnSale(input) } },
}));

const { SaleReturnPanel } = await import("./sale-return-panel");

const SALE_ID = "00000000-0000-4000-8000-000000000072";
const RETURNED_FIELD = { name: /^Devolver agora: Blusa/ };
const RESTOCKED_FIELD = { name: "Volta ao estoque: Blusa" };
const MORE_RETURNED = {
  name: "Mais uma unidade em Devolver agora: Blusa",
};
const MORE_RESTOCKED = {
  name: "Mais uma unidade em Volta ao estoque: Blusa",
};
const REASON_FIELD = { name: /Motivo/ };
const REVIEW_BUTTON = { name: "Revisar devolução" };
const CONFIRM_BUTTON = { name: "Confirmar devolução" };
const LONG_JOURNEY = 20_000;
const ROWS = [
  {
    available: 2,
    label: "Blusa",
    position: 0,
    restocked: 0,
    returned: 0,
    sold: 2,
  },
];

function Screen() {
  const ignore = useCallback(() => undefined, []);
  return (
    <SaleReturnPanel
      finalFocus={undefined}
      onClose={ignore}
      onSaleChanged={ignore}
      open
      organizationId="loja-a"
      paymentParts={1}
      rows={ROWS}
      saleId={SALE_ID}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function chooseReason(user: User, name: string) {
  await user.click(screen.getByRole("combobox", REASON_FIELD));
  await user.click(await screen.findByRole("option", { name }));
}

function restockedValue(): string {
  return (screen.getByRole("textbox", RESTOCKED_FIELD) as HTMLInputElement)
    .value;
}

beforeEach(() => {
  returnSale.mockReset();
  returnSale.mockResolvedValue({
    lines: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
    replayed: false,
  });
});

afterEach(cleanup);

describe("a return with «Item com defeito»", () => {
  it(
    "says no unit goes back to stock in the review and sends 0 as restocked",
    async () => {
      const user = userEvent.setup();
      render(<Screen />);
      await user.type(await screen.findByRole("textbox", RETURNED_FIELD), "1");
      expect(restockedValue()).toBe("1");
      await chooseReason(user, "Item com defeito");
      expect(restockedValue()).toBe("0");

      await user.click(screen.getByRole("button", REVIEW_BUTTON));
      expect(
        screen.getByText("Blusa: 1 devolvida, nenhuma volta ao estoque")
      ).toBeTruthy();
      await user.click(screen.getByRole("button", CONFIRM_BUTTON));

      await waitFor(() => expect(returnSale).toHaveBeenCalledTimes(1));
      expect(returnSale).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
          reasonCode: "defective",
        })
      );
    },
    LONG_JOURNEY
  );

  it(
    "stays at 0 on + of «Devolver agora», and keeps what the person puts back with +",
    async () => {
      const user = userEvent.setup();
      render(<Screen />);
      await screen.findByRole("textbox", RETURNED_FIELD);
      await chooseReason(user, "Item com defeito");
      await user.click(screen.getByRole("button", MORE_RETURNED));
      await user.click(screen.getByRole("button", MORE_RETURNED));
      expect(restockedValue()).toBe("0");

      await user.click(screen.getByRole("button", MORE_RESTOCKED));
      expect(restockedValue()).toBe("1");
      await chooseReason(user, "Cliente desistiu");
      expect(restockedValue()).toBe("1");
    },
    LONG_JOURNEY
  );
});
