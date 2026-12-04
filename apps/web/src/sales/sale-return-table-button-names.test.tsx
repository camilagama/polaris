// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReturnDraft, ReturnTableRow } from "./sale-return-model";
import { ReturnTable } from "./sale-return-table";

const ROW: ReturnTableRow = {
  available: 3,
  label: "Caneca esmaltada",
  position: 0,
  restocked: 0,
  returned: 0,
  sold: 3,
};

const DRAFT: ReturnDraft = {
  lines: [
    {
      available: 3,
      label: "Caneca esmaltada",
      position: 0,
      restocked: "1",
      restockedTouched: true,
      returned: "2",
    },
  ],
  reasonCode: "",
  reasonNote: "",
};

afterEach(cleanup);

function renderTable(
  onReturned = vi.fn<(position: number, text: string) => void>(),
  onRestocked = vi.fn<(position: number, text: string) => void>()
) {
  render(
    <ReturnTable
      draft={DRAFT}
      errors={{ lines: {} }}
      onRestocked={onRestocked}
      onReturned={onReturned}
      rows={[ROW]}
    />
  );
  return { onRestocked, onReturned };
}

describe("ReturnTable button names", () => {
  it("gives each of the four buttons of an item a name of its own, with the field in it", () => {
    renderTable();
    const names = [
      "Menos uma unidade em Devolver agora: Caneca esmaltada",
      "Mais uma unidade em Devolver agora: Caneca esmaltada",
      "Menos uma unidade em Volta ao estoque: Caneca esmaltada",
      "Mais uma unidade em Volta ao estoque: Caneca esmaltada",
    ];
    for (const name of names) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.getAllByRole("button")).toHaveLength(4);
  });

  it("each button changes its own field", async () => {
    const { onRestocked, onReturned } = renderTable();
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", {
        name: "Mais uma unidade em Devolver agora: Caneca esmaltada",
      })
    );
    expect(onReturned).toHaveBeenCalledWith(0, "3");
    expect(onRestocked).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", {
        name: "Menos uma unidade em Volta ao estoque: Caneca esmaltada",
      })
    );
    expect(onRestocked).toHaveBeenCalledWith(0, "0");
  });
});
