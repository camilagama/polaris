// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { LoadErrorNotice, ProductsHeader } from "./products-page-parts";

const noop = () => undefined;

afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });

function header(showNew: boolean) {
  const buttonRef = createRef<HTMLButtonElement>();
  const importButtonRef = createRef<HTMLButtonElement>();
  render(
    <ProductsHeader
      buttonRef={buttonRef}
      importButtonRef={importButtonRef}
      isOffline={false}
      onImport={noop}
      onNew={noop}
      showNew={showNew}
    />
  );
  return { buttonRef, importButtonRef };
}

describe("o título de Produtos", () => {
  it("em Arquivados não oferece 'Novo produto' nem 'Importar planilha'", () => {
    header(false);
    expect(screen.getByRole("heading", { name: "Produtos" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("o foco devolvido depois de um diálogo cai no botão que o abre: cada um no seu", () => {
    const { buttonRef, importButtonRef } = header(true);

    act(() => buttonRef.current?.focus());
    expect(document.activeElement).toBe(button("Novo produto"));
    act(() => importButtonRef.current?.focus());
    expect(document.activeElement).toBe(button("Importar planilha"));
  });
});

/** The way Produtos wires the notice: the title takes the focus the notice drops when it leaves. */
function Page({ failed }: { failed: boolean }) {
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(failed);
  return (
    <>
      <h1 ref={focus.title} tabIndex={-1}>
        Produtos
      </h1>
      {failed ? (
        <LoadErrorNotice
          message="Não foi possível carregar os produtos."
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={noop}
        />
      ) : null}
    </>
  );
}

describe("o aviso de leitura de Produtos e o foco", () => {
  it("quem saiu de 'Tentar novamente' não é puxado para o título quando o aviso some", () => {
    const { rerender } = render(<Page failed />);
    const retry = button("Tentar novamente");
    act(() => retry.focus());
    act(() => retry.blur());

    rerender(<Page failed={false} />);
    expect(document.activeElement).toBe(document.body);
  });

  it("quem estava em 'Tentar novamente' quando o aviso some vai para o título", () => {
    const { rerender } = render(<Page failed />);
    act(() => button("Tentar novamente").focus());

    rerender(<Page failed={false} />);
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Produtos" })
    );
  });
});
