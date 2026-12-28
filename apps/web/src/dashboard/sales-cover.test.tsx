// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type SalesCoverFocus, useSalesCover } from "./sales-cover";

function Card({ open, outer }: { open: boolean; outer?: SalesCoverFocus }) {
  const title = useRef<HTMLHeadingElement>(null);
  const cover = useSalesCover({
    count: 2,
    outer,
    title,
    way: open ? { onOpen: () => undefined, when: "de hoje" } : null,
  });
  return (
    <>
      <h1 ref={title} tabIndex={-1}>
        Resultado
      </h1>
      {cover}
    </>
  );
}

const ARROW = "Ver as 2 vendas de hoje no Histórico";

afterEach(cleanup);

describe("the arrow of the sales card", () => {
  it("sends the focus to the title when it leaves under it", () => {
    const view = render(<Card open />);
    act(() => screen.getByRole("button", { name: ARROW }).focus());

    view.rerender(<Card open={false} />);

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Resultado" })
    );
  });

  it("tells who starts watching the card later that the focus came and left", () => {
    const outer = { onBlur: vi.fn(), onFocus: vi.fn() };
    const view = render(<Card open />);
    view.rerender(<Card open outer={outer} />);
    const arrow = screen.getByRole("button", { name: ARROW });

    act(() => arrow.focus());

    expect(outer.onFocus).toHaveBeenCalledOnce();

    act(() => arrow.blur());

    expect(outer.onBlur).toHaveBeenCalledOnce();
  });

  it("does not send the focus to the title after the person has left it", () => {
    const view = render(<Card open />);
    const arrow = screen.getByRole("button", { name: ARROW });
    act(() => arrow.focus());
    // a click on an empty part of the page: nothing else takes the focus
    act(() => arrow.blur());

    view.rerender(<Card open={false} />);

    expect(screen.queryByRole("button", { name: ARROW })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});
