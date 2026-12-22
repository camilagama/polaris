// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { FocusEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFocusTitleWhenGone } from "./use-focus-title-when-gone";

type Handles = ReturnType<typeof useFocusTitleWhenGone<HTMLHeadingElement>>;

let handles: Handles | null = null;

function List({
  busy = false,
  otherDisabled = false,
  visible,
}: {
  busy?: boolean;
  otherDisabled?: boolean;
  visible: boolean;
}) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(visible);
  handles = focus;
  return (
    <div>
      <h1 ref={focus.title} tabIndex={-1}>
        Lista
      </h1>
      <button disabled={otherDisabled} type="button">
        Outro
      </button>
      {visible ? (
        <button
          disabled={busy}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          type="button"
        >
          Carregar mais
        </button>
      ) : null}
    </div>
  );
}

afterEach(() => {
  cleanup();
  (document.activeElement as HTMLElement | null)?.blur();
  vi.restoreAllMocks();
  handles = null;
});

const title = () => screen.getByRole("heading", { name: "Lista" });

describe("useFocusTitleWhenGone só leva o foco ao título de quem estava com ele no controle", () => {
  it("o título não recebe o foco quando o controle some sem a pessoa ter passado por ele", () => {
    const { rerender } = render(<List visible />);
    expect(document.activeElement).toBe(document.body);

    rerender(<List visible={false} />);

    expect(document.activeElement).toBe(document.body);
  });

  it("quem saiu do controle para outro, que depois ficou desligado, não é puxado ao título quando o controle some", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const other = screen.getByRole("button", { name: "Outro" });
    button.focus();
    fireEvent.focus(button);
    other.focus();
    fireEvent.blur(button);

    rerender(<List otherDisabled visible />);
    expect(other.matches(":disabled")).toBe(true);
    rerender(<List otherDisabled visible={false} />);

    expect(document.activeElement).toBe(other);
  });

  it("o botão que o navegador desliga com o foco nele (o foco cai no corpo) mantém a guarda: o foco vai ao título quando ele some", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);
    rerender(<List busy visible />);
    expect((button as HTMLButtonElement).disabled).toBe(true);

    const active = vi
      .spyOn(document, "activeElement", "get")
      .mockReturnValue(document.body);
    fireEvent.blur(button);
    active.mockRestore();

    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(title());
  });

  it("o blur de um controle que já saiu da página (o foco não foi a lugar nenhum) mantém a guarda", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);

    const gone = document.createElement("button");
    act(() => {
      handles?.onBlur({ target: gone } as unknown as FocusEvent<HTMLElement>);
    });

    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(title());
  });
});
