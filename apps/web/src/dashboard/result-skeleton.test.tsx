// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ResultSkeleton } from "./dashboard-page";

afterEach(cleanup);

describe("ResultSkeleton", () => {
  it("holds the line right under the strip of cards with LineSkeleton", () => {
    render(<ResultSkeleton canCreateExpense />);
    const status = screen.getByRole("status");
    const line = status.querySelector('[data-slot="line-skeleton"]');
    expect(line).not.toBeNull();
    expect(line?.getAttribute("aria-hidden")).toBe("true");
    expect(line?.previousElementSibling?.hasAttribute("data-kpi-row")).toBe(
      true
    );
    expect(status.querySelectorAll('[data-slot="line-skeleton"]')).toHaveLength(
      1
    );
  });

  it("names the wait once and keeps the four cards", () => {
    render(<ResultSkeleton canCreateExpense={false} />);
    const status = screen.getByRole("status");
    const wait = "Carregando o resultado…";
    expect((status.textContent ?? "").split(wait).length - 1).toBe(1);
    const strip = status.querySelector("[data-kpi-row]");
    expect(strip?.children).toHaveLength(4);
  });
});
