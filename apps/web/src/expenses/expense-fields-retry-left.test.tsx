// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { LoadError } from "./expense-fields";

const noop = () => undefined;

/** A read notice wired as the screens wire it: the focus that leaves with the notice goes to the title. */
function Screen({ failed }: { failed: boolean }) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(failed);
  return (
    <>
      <h1 ref={focus.title} tabIndex={-1}>
        Despesas
      </h1>
      {failed ? (
        <LoadError
          message="Não foi possível ler as categorias. Tente novamente."
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={noop}
        />
      ) : null}
    </>
  );
}

const retry = () =>
  screen.getByRole("button", { name: "Tentar novamente" }) as HTMLElement;

afterEach(cleanup);

describe("LoadError: o foco quando o aviso sai sozinho", () => {
  it("quem já saiu de Tentar novamente não é puxado para o título", () => {
    const view = render(<Screen failed />);
    retry().focus();
    retry().blur();

    view.rerender(<Screen failed={false} />);

    expect(document.activeElement).toBe(document.body);
  });

  it("quem ainda estava em Tentar novamente vai para o título", () => {
    const view = render(<Screen failed />);
    retry().focus();

    view.rerender(<Screen failed={false} />);

    expect(document.activeElement).toBe(screen.getByRole("heading"));
  });
});
