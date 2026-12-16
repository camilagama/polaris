// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "./use-focus-title-when-gone";

function List({
  otherDisabled,
  visible,
}: {
  otherDisabled: boolean;
  visible: boolean;
}) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(visible);
  return (
    <div>
      <h1 ref={focus.title} tabIndex={-1}>
        Lista
      </h1>
      <button disabled={otherDisabled} type="button">
        Outro
      </button>
      {visible ? (
        <button onBlur={focus.onBlur} onFocus={focus.onFocus} type="button">
          Carregar mais
        </button>
      ) : null}
    </div>
  );
}

afterEach(cleanup);

describe("useFocusTitleWhenGone com o foco num controle desligado", () => {
  it("leva o foco ao título quando o botão some e o foco está num controle disabled", () => {
    const { rerender } = render(<List otherDisabled={false} visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const other = screen.getByRole("button", { name: "Outro" });
    other.focus();
    fireEvent.focus(button);
    rerender(<List otherDisabled visible />);
    expect(document.activeElement).toBe(other);
    expect(other.matches(":disabled")).toBe(true);
    rerender(<List otherDisabled visible={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });
});
