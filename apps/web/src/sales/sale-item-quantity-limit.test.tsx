// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaThumbsFlagProvider } from "../lib/media-thumbs-flag";
import type { ItemDraft } from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;

function Line() {
  const [item, setItem] = useState<ItemDraft>({
    chargedUnitPrice: "49,90",
    draftId: "d1",
    label: "Camiseta · Preta",
    listedUnitPrice: "59,90",
    productId: "11111111-1111-4111-8111-111111111111",
    quantity: "1",
    variantId: "22222222-2222-4222-8222-222222222222",
  });
  const handleChange = useCallback(
    (_draftId: string, patch: Partial<ItemDraft>) =>
      setItem((current) => ({ ...current, ...patch })),
    []
  );
  return (
    <MediaThumbsFlagProvider enabled={false}>
      <ItemEditor
        canAdjustStock={false}
        canRemove={false}
        errors={{}}
        index={0}
        item={item}
        localSearch={undefined}
        onChange={handleChange}
        onPick={noop}
        onRemove={noop}
        organizationId="org"
        priceHint={null}
        stock={{}}
        stockWarning={undefined}
        summaryLine={undefined}
      />
    </MediaThumbsFlagProvider>
  );
}

const button = (name: string) =>
  screen.getByRole("button", { name: `${name} de Camiseta · Preta` });
const QUANTITY_FIELD = /Quantidade/;
const field = () =>
  screen.getByRole("textbox", { name: QUANTITY_FIELD }) as HTMLInputElement;

afterEach(cleanup);

describe("o − da quantidade no mínimo, na linha da venda", {
  timeout: 30_000,
}, () => {
  it("o toque não muda nada: a linha continua com 1 e o + ainda soma", async () => {
    const user = userEvent.setup();
    render(<Line />);
    await user.click(button("Menos uma unidade"));
    expect(field().value).toBe("1");
    await user.click(button("Mais uma unidade"));
    expect(field().value).toBe("2");
  });
});
