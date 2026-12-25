// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const RETRY = { hidden: true, name: "Tentar novamente" };
const AFTER = "Depois do campo";

afterEach(cleanup);

describe("Tentar novamente em Trocar", () => {
  it("Tab a partir do botão sai do campo e cancela a troca", async () => {
    const cancelled = vi.fn();
    const localSearch = vi.fn().mockRejectedValue(new Error("offline"));
    render(
      <>
        <VariantSearch
          autoFocus
          error={undefined}
          id="line"
          localSearch={localSearch}
          onCancel={cancelled}
          onPick={vi.fn()}
          organizationId="org-1"
        />
        <button type="button">{AFTER}</button>
      </>
    );
    const user = userEvent.setup();
    const retry = await screen.findByRole("button", RETRY);
    await user.tab();
    expect(document.activeElement).toBe(retry);
    expect(cancelled).not.toHaveBeenCalled();
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { hidden: true, name: AFTER })
    );
    await waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
  });
});
