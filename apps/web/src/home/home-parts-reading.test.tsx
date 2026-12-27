// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { BlockError, KeptHeight } from "./home-parts";

const SENTENCE = "Não foi possível carregar o resultado.";
const SENTENCE_WITH_ASK = `${SENTENCE} Tente novamente.`;

const noRetry = () => undefined;

let height = 0;
let original: PropertyDescriptor | undefined;

beforeEach(() => {
  height = 0;
  original = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight"
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => height,
  });
});

afterEach(() => {
  cleanup();
  if (original) {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", original);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
  }
});

describe("o aviso de erro de um bloco do Início", () => {
  it("com o botão, a frase não repete o pedido de tentar novamente", () => {
    render(<BlockError message={SENTENCE_WITH_ASK} onRetry={noRetry} />);

    expect(screen.getByText(SENTENCE)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("sem o botão, a frase fica inteira", () => {
    render(<BlockError message={SENTENCE_WITH_ASK} onRetry={null} />);

    expect(screen.getByText(SENTENCE_WITH_ASK)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

function Figures({ failed }: { failed: boolean }) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(failed);
  return (
    <>
      <h1 ref={focus.title} tabIndex={-1}>
        Início
      </h1>
      {failed ? (
        <BlockError
          message={SENTENCE}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={noRetry}
        />
      ) : (
        <p>Cartões</p>
      )}
    </>
  );
}

describe("o foco quando o aviso de erro sai", () => {
  const retry = () => screen.getByRole("button", { name: "Tentar novamente" });
  const title = () => screen.getByRole("heading", { name: "Início" });

  it("quem estava no botão vai para o título", () => {
    const { rerender } = render(<Figures failed />);
    act(() => retry().focus());

    rerender(<Figures failed={false} />);

    expect(document.activeElement).toBe(title());
  });

  it("quem já tinha saído do botão não é puxado para o título", () => {
    const { rerender } = render(<Figures failed />);
    act(() => retry().focus());
    act(() => retry().blur());

    rerender(<Figures failed={false} />);

    expect(document.activeElement).toBe(document.body);
  });
});

describe("a altura guardada de um bloco", () => {
  const block = (keep: boolean) => (
    <KeptHeight keep={keep} measure>
      <p>conteúdo</p>
    </KeptHeight>
  );

  it("é a do último desenho com números, também quando só o conteúdo mudou de altura", () => {
    height = 240;
    const { container, rerender } = render(block(false));
    height = 300;
    rerender(block(false));

    height = 90;
    rerender(block(true));

    expect((container.firstElementChild as HTMLElement).style.minHeight).toBe(
      "300px"
    );
  });
});
