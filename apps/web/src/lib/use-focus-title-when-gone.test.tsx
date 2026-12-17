// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFocusTitleWhenGone } from "./use-focus-title-when-gone";

function List({ busy = false, visible }: { busy?: boolean; visible: boolean }) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(visible);
  return (
    <div>
      <h1 ref={focus.title} tabIndex={-1}>
        Lista
      </h1>
      <button type="button">Outro</button>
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

afterEach(cleanup);

describe("useFocusTitleWhenGone", () => {
  it("leva o foco ao título quando o botão some com o foco nele", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });

  it("não mexe no foco quando o botão some e o foco estava em outro lugar", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const other = screen.getByRole("button", { name: "Outro" });
    button.focus();
    fireEvent.focus(button);
    other.focus();
    fireEvent.blur(button);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(other);
  });

  it("o blur de um botão desligado não conta: o foco ainda vai ao título quando ele some", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);
    rerender(<List busy visible />);
    fireEvent.blur(screen.getByRole("button", { name: "Carregar mais" }));
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });

  it("takes the focus once: a later disappearance without the person focusing the button again leaves it alone", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
    (document.activeElement as HTMLElement | null)?.blur();
    rerender(<List visible />);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves the focus where the person put it when the button went off before they moved", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const other = screen.getByRole("button", { name: "Outro" });
    button.focus();
    fireEvent.focus(button);
    rerender(<List busy visible />);
    fireEvent.blur(screen.getByRole("button", { name: "Carregar mais" }));
    other.focus();
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(other);
  });

  it("focuses the title without scrolling the page", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const focus = vi.spyOn(
      screen.getByRole("heading", { name: "Lista" }),
      "focus"
    );
    button.focus();
    fireEvent.focus(button);
    rerender(<List visible={false} />);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("o blur da janela (o foco continua no botão) mantém a guarda: o foco vai ao título quando ele some", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();
    fireEvent.focus(button);
    fireEvent.blur(button);
    expect(document.activeElement).toBe(button);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });

  it("o blur de quem foi a outro controle solta a guarda mesmo depois de um blur de janela", () => {
    const { rerender } = render(<List visible />);
    const button = screen.getByRole("button", { name: "Carregar mais" });
    const other = screen.getByRole("button", { name: "Outro" });
    button.focus();
    fireEvent.focus(button);
    fireEvent.blur(button);
    other.focus();
    fireEvent.blur(button);
    rerender(<List visible={false} />);
    expect(document.activeElement).toBe(other);
  });

  it("duas chamadas dividem um título: cada uma leva o foco quando o seu controle some", () => {
    function Pair({ first, second }: { first: boolean; second: boolean }) {
      const a = useFocusTitleWhenGone<HTMLHeadingElement>(first);
      const b = useFocusTitleWhenGone<HTMLHeadingElement>(second, a.title);
      return (
        <div>
          <h1 ref={a.title} tabIndex={-1}>
            Lista
          </h1>
          {second ? (
            <a href="/x" onBlur={b.onBlur} onFocus={b.onFocus}>
              Ler
            </a>
          ) : null}
        </div>
      );
    }
    const { rerender } = render(<Pair first={false} second />);
    const link = screen.getByRole("link", { name: "Ler" });
    link.focus();
    fireEvent.focus(link);
    rerender(<Pair first={false} second={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });

  it("duas chamadas no mesmo título: a primeira leva o foco e a segunda, ao sair no mesmo quadro, não o tira de lá", () => {
    function Pair({ both }: { both: boolean }) {
      const a = useFocusTitleWhenGone<HTMLHeadingElement>(both);
      const b = useFocusTitleWhenGone<HTMLHeadingElement>(both, a.title);
      return (
        <div>
          <h1 ref={a.title} tabIndex={-1}>
            Lista
          </h1>
          {both ? (
            <>
              <button onBlur={a.onBlur} onFocus={a.onFocus} type="button">
                Primeiro
              </button>
              <a href="/x" onBlur={b.onBlur} onFocus={b.onFocus}>
                Ler
              </a>
            </>
          ) : null}
        </div>
      );
    }
    const { rerender } = render(<Pair both />);
    const button = screen.getByRole("button", { name: "Primeiro" });
    button.focus();
    fireEvent.focus(button);
    rerender(<Pair both={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Lista" })
    );
  });

  describe("com os eventos no bloco que guarda os controles, não em cada um", () => {
    function Block({
      busy = false,
      visible,
    }: {
      busy?: boolean;
      visible: boolean;
    }) {
      const focus = useFocusTitleWhenGone<HTMLHeadingElement>(visible);
      const events = { onBlur: focus.onBlur, onFocus: focus.onFocus };
      return (
        <div>
          <h1 ref={focus.title} tabIndex={-1}>
            Lista
          </h1>
          <button type="button">Outro</button>
          {visible ? (
            <section aria-label="Bloco" {...events}>
              <button disabled={busy} type="button">
                Primeiro
              </button>
              <button type="button">Segundo</button>
            </section>
          ) : null}
        </div>
      );
    }

    it("o controle que o navegador desliga com o foco nele (o blur chega ao bloco com o alvo no botão) não solta a guarda: quando o bloco sai, o foco vai ao título", () => {
      const { rerender } = render(<Block visible />);
      const first = screen.getByRole("button", { name: "Primeiro" });
      first.focus();
      fireEvent.focus(first);
      rerender(<Block busy visible />);
      fireEvent.blur(screen.getByRole("button", { name: "Primeiro" }));
      (document.activeElement as HTMLElement | null)?.blur();
      rerender(<Block visible={false} />);
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Lista" })
      );
    });

    it("quem foi a outro controle do mesmo bloco continua guardado: se o bloco sai, o foco vai ao título", () => {
      const { rerender } = render(<Block visible />);
      const first = screen.getByRole("button", { name: "Primeiro" });
      const second = screen.getByRole("button", { name: "Segundo" });
      first.focus();
      fireEvent.focus(first);
      second.focus();
      fireEvent.blur(first);
      fireEvent.focus(second);
      rerender(<Block visible={false} />);
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Lista" })
      );
    });

    it("quem saiu do bloco para outro lugar solta a guarda", () => {
      const { rerender } = render(<Block visible />);
      const first = screen.getByRole("button", { name: "Primeiro" });
      const other = screen.getByRole("button", { name: "Outro" });
      first.focus();
      fireEvent.focus(first);
      other.focus();
      fireEvent.blur(first);
      rerender(<Block visible={false} />);
      expect(document.activeElement).toBe(other);
    });
  });
});
