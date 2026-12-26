// @vitest-environment happy-dom
import { act, createRef, type ReactNode, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import { ResultNotice } from "./result-notice";

let host: HTMLElement;
let root: Root;
const noop = () => undefined;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

const button = (name: string) =>
  [...host.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === name
  );

function click(name: string) {
  const found = button(name);
  if (!found) {
    throw new Error(`não achei o botão ${name}`);
  }
  act(() => found.click());
}

/** The name a browser reads for the region: the first element of the page with each id, in order. */
function nameOf(region: Element) {
  return (region.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .map((id) => host.querySelector(`[id="${id}"]`)?.textContent)
    .join(" ");
}

describe("ResultNotice: os botões fazem o que dizem", () => {
  it.each([
    [
      "Tentar novamente",
      (run: () => void) => ({ error: "Falhou.", onRetryError: run }),
    ],
    [
      "Fechar e conferir",
      (run: () => void) => ({
        uncertain: "Não sabemos se salvou.",
        uncertainAction: { label: "Fechar e conferir", onClick: run },
      }),
    ],
    [
      "Cadastrar outro",
      (run: () => void) => ({
        notice: "Cliente cadastrado.",
        noticeAction: { label: "Cadastrar outro", onClick: run },
      }),
    ],
  ])("%s roda a ação da tela", (name, props) => {
    const run = vi.fn();
    render(<ResultNotice regionRef={createRef()} {...props(run)} />);
    click(name);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("Desfazer que não pode rodar não desfaz, mesmo acionado", () => {
    const undo = vi.fn();
    render(
      <ResultNotice
        notice="Despesa anulada."
        onUndo={undo}
        regionRef={createRef()}
        undoDisabled
      />
    );
    click("Desfazer");
    expect(undo).not.toHaveBeenCalled();
  });
});

describe("ResultNotice: o que se lê", () => {
  it("o que vem depois do erro (o caminho para o Pro) aparece, e fica fora do nome da região", () => {
    render(
      <ResultNotice
        error="Limite do plano."
        errorExtra={<a href="/assinatura">Conhecer o Pro</a>}
        regionRef={createRef()}
      />
    );
    expect(host.querySelector('a[href="/assinatura"]')?.textContent).toBe(
      "Conhecer o Pro"
    );
    const region = host.querySelector('[role="group"]') as Element;
    expect(nameOf(region)).toBe("Limite do plano.");
  });

  it("com link e Desfazer ao lado, o nome da região é só a frase", () => {
    render(
      <ResultNotice
        notice="Cliente arquivado."
        noticeAction={{ label: "Cadastrar outro", onClick: noop }}
        onUndo={noop}
        regionRef={createRef()}
      />
    );
    const region = host.querySelector('[role="group"]') as Element;
    expect(nameOf(region)).toBe("Cliente arquivado.");
  });

  it("com Tentar novamente embaixo, a frase do erro não pede para tentar de novo", () => {
    render(
      <ResultNotice
        error="Não foi possível abrir o produto. Tente novamente."
        onRetryError={noop}
        regionRef={createRef()}
      />
    );
    const region = host.querySelector('[role="group"]') as Element;
    expect(nameOf(region)).toBe("Não foi possível abrir o produto.");
  });
});

/** A screen whose read failed: the retry takes the error away, and its button with it. */
function FailedScreen() {
  const [error, setError] = useState<string | null>("Falhou.");
  const retry = useFocusTitleWhenGone<HTMLHeadingElement>(error !== null);
  const clear = useCallback(() => setError(null), []);
  return (
    <>
      <h2 ref={retry.title} tabIndex={-1}>
        Produtos
      </h2>
      <ResultNotice
        error={error}
        onRetryBlur={retry.onBlur}
        onRetryError={clear}
        onRetryFocus={retry.onFocus}
        regionRef={createRef()}
      />
      <button onClick={clear} type="button">
        a leitura chegou
      </button>
    </>
  );
}

const title = () => host.querySelector("h2");

describe("ResultNotice: o foco", () => {
  it("o foco que a tela manda para o resultado cai na região do aviso", () => {
    const region = createRef<HTMLDivElement>();
    render(<ResultNotice notice="Salvo." regionRef={region} />);
    act(() => region.current?.focus());
    expect(document.activeElement).toBe(host.querySelector('[role="group"]'));
  });

  it("quem tocou em Tentar novamente vai ao título quando o botão sai", () => {
    render(<FailedScreen />);
    act(() => button("Tentar novamente")?.focus());
    click("Tentar novamente");
    expect(document.activeElement).toBe(title());
  });

  it("quem já saiu do Tentar novamente não é levado ao título quando o aviso some", () => {
    render(<FailedScreen />);
    act(() => button("Tentar novamente")?.focus());
    act(() => button("Tentar novamente")?.blur());
    click("a leitura chegou");
    expect(button("Tentar novamente")).toBeUndefined();
    expect(document.activeElement).not.toBe(title());
  });
});
