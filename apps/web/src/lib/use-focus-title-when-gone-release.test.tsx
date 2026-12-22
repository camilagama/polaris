// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "./use-focus-title-when-gone";

type Handles = ReturnType<typeof useFocusTitleWhenGone<HTMLHeadingElement>>;

let first: Handles | null = null;
let second: Handles | null = null;

function Block({
  firstVisible,
  secondVisible,
}: {
  firstVisible: boolean;
  secondVisible: boolean;
}) {
  const one = useFocusTitleWhenGone<HTMLHeadingElement>(firstVisible);
  const two = useFocusTitleWhenGone<HTMLHeadingElement>(
    secondVisible,
    one.title
  );
  first = one;
  second = two;
  const { onFocus: focusOne } = one;
  const { onFocus: focusTwo } = two;
  const onFocus = useCallback(() => {
    focusOne();
    focusTwo();
  }, [focusOne, focusTwo]);
  return (
    <div>
      <h1 ref={one.title} tabIndex={-1}>
        Atenção
      </h1>
      {firstVisible ? (
        <button onFocus={onFocus} type="button">
          Sem estoque
        </button>
      ) : null}
      {secondVisible ? (
        <button onFocus={onFocus} type="button">
          Sem custo
        </button>
      ) : null}
    </div>
  );
}

afterEach(() => {
  cleanup();
  (document.activeElement as HTMLElement | null)?.blur();
  first = null;
  second = null;
});

const title = () => screen.getByRole("heading", { name: "Atenção" });

function leaveWithFocusOnTitleOfTheFirst() {
  const view = render(<Block firstVisible secondVisible />);
  const button = screen.getByRole("button", { name: "Sem estoque" });
  button.focus();
  fireEvent.focus(button);
  view.rerender(<Block firstVisible={false} secondVisible />);
  expect(document.activeElement).toBe(title());
  act(() => {
    title().blur();
  });
  expect(document.activeElement).toBe(document.body);
  return view;
}

describe("useFocusTitleWhenGone com dois controles no mesmo bloco e o foco que saiu dele", () => {
  it("sem release, o segundo controle ainda acha que tem o foco e o puxa ao título quando some", () => {
    const view = leaveWithFocusOnTitleOfTheFirst();

    view.rerender(<Block firstVisible={false} secondVisible={false} />);

    expect(document.activeElement).toBe(title());
  });

  it("release dos dois esquece o foco que saiu do bloco: o segundo controle some sem puxar o foco ao título", () => {
    const view = leaveWithFocusOnTitleOfTheFirst();

    act(() => {
      first?.release();
      second?.release();
    });
    view.rerender(<Block firstVisible={false} secondVisible={false} />);

    expect(document.activeElement).toBe(document.body);
  });
});
