// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaleDraftBar } from "./sale-draft-bar";

const IN_PROGRESS = "Venda em andamento";
const CLEAR = { name: "Limpar venda" };

interface BarProps {
  canClear?: boolean;
  open: boolean;
}

const bar = ({ canClear = true, open }: BarProps) => (
  <SaleDraftBar
    canClear={canClear}
    count={{ lines: 1, units: 2 }}
    newDayNotice={null}
    notice={null}
    onClear={vi.fn()}
    open={open}
  />
);

describe("Venda em andamento and Limpar venda under the title", () => {
  afterEach(cleanup);

  it("says nothing in the first render, even with a sale in progress, so the status arrives as a change", () => {
    const html = renderToStaticMarkup(bar({ open: true }));
    expect(html).not.toContain(IN_PROGRESS);
    expect(html).not.toContain("Limpar venda");
  });

  it("shows the status and Limpar venda after the mount when there is a sale in progress", () => {
    render(bar({ open: true }));
    expect(screen.getByRole("status").textContent).toBe(IN_PROGRESS);
    expect(screen.getByRole("button", CLEAR)).toBeTruthy();
  });

  it("shows the status without Limpar venda while the cart is not the person's to clear", () => {
    render(bar({ canClear: false, open: true }));
    expect(screen.getByRole("status").textContent).toBe(IN_PROGRESS);
    expect(screen.queryByRole("button", CLEAR)).toBeNull();
  });

  it("shows neither after the mount when there is no sale in progress", () => {
    render(bar({ open: false }));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
    expect(screen.queryByRole("button", CLEAR)).toBeNull();
  });
});
