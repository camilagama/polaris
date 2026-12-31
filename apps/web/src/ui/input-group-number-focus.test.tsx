// @vitest-environment happy-dom
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Input } from "./input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group";

/**
 * The filled number field selects its content when it receives the focus, so that typing replaces it. happy-dom
 * places no caret of its own, so a press here is the events the browser raises around it; the caret itself, the
 * finger and the second tap are measured in e2e/number-field-touch.e2e.ts.
 */
const mounted: (() => void)[] = [];

function mount(node: ReactNode): HTMLInputElement {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const input = container.querySelector("input");
  if (!input) {
    throw new Error("Nada de campo na tela.");
  }
  return input;
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

const field = (props: ComponentProps<typeof Input> = {}) =>
  mount(<Input aria-label="Campo" {...props} />);

const dispatch = (target: Element, event: Event) =>
  act(() => {
    target.dispatchEvent(event);
  });

const mouse = (target: Element, type: string, init: MouseEventInit = {}) =>
  dispatch(target, new MouseEvent(type, { bubbles: true, ...init }));

const selection = (input: HTMLInputElement) => [
  input.selectionStart,
  input.selectionEnd,
];

/** The caret at the end, as a press at the right of the text leaves it, with nothing selected. */
function caretAtEnd(input: HTMLInputElement) {
  input.setSelectionRange(input.value.length, input.value.length);
}

/** A click or a tap on a field: the press gives it the focus, the browser places the caret, then the release. */
function press(input: HTMLInputElement, between: () => void = () => undefined) {
  mouse(input, "mousedown");
  act(() => input.focus());
  caretAtEnd(input);
  between();
  mouse(input, "mouseup");
}

describe("o campo de número preenchido ao receber o foco", () => {
  it.each(["numeric", "decimal"] as const)(
    "AC-1 AC-2 seleciona tudo no toque ou no clique (%s)",
    (inputMode) => {
      const input = field({ defaultValue: "49,90", inputMode });
      press(input);
      expect(selection(input)).toEqual([0, 5]);
    }
  );

  it("AC-3 seleciona no foco sem ponteiro: Tab ou código", () => {
    const input = field({ defaultValue: "12", inputMode: "numeric" });
    caretAtEnd(input);
    act(() => input.focus());
    expect(selection(input)).toEqual([0, 2]);
  });

  it("AC-3 vale para o campo com texto ao lado (o R$), também pelo toque na faixa", () => {
    const input = mount(
      <InputGroup>
        <InputGroupAddon>R$</InputGroupAddon>
        <InputGroupInput
          aria-label="Preço"
          defaultValue="49,90"
          inputMode="decimal"
        />
      </InputGroup>
    );
    caretAtEnd(input);
    mouse(input.parentElement as HTMLElement, "click");
    expect(document.activeElement).toBe(input);
    expect(selection(input)).toEqual([0, 5]);
  });

  it("o botão direito num campo sem foco já seleciona: o soltar pode não chegar", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    caretAtEnd(input);
    mouse(input, "mousedown", { button: 2 });
    act(() => input.focus());
    expect(selection(input)).toEqual([0, 5]);
  });

  it("o toque na faixa do campo já focado não tira o foco dele", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    const band = input.parentElement as HTMLElement;
    const pressBand = () => {
      const event = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
      });
      dispatch(band, event);
      return event.defaultPrevented;
    };
    expect(pressBand()).toBe(false);
    press(input);
    expect(pressBand()).toBe(true);
    input.setSelectionRange(2, 2);
    mouse(band, "click");
    expect(selection(input)).toEqual([2, 2]);
  });

  it("deixa o trecho que o mouse arrastou selecionado", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    press(input, () => input.setSelectionRange(1, 3));
    expect(selection(input)).toEqual([1, 3]);
  });

  it("AC-5 o segundo toque no campo focado não seleciona de novo", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    press(input);
    mouse(input, "mousedown");
    // dropped before the browser places the caret: a finger on a selection would keep it
    expect(selection(input)).toEqual([5, 5]);
    input.setSelectionRange(2, 2);
    mouse(input, "mouseup");
    expect(selection(input)).toEqual([2, 2]);
  });

  it.each([
    ["o botão direito, que copia", { button: 2 }],
    ["o clique com Shift, que estende", { shiftKey: true }],
  ])("mantém a seleção com %s", (_name, init) => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    press(input);
    mouse(input, "mousedown", init);
    expect(selection(input)).toEqual([0, 5]);
  });

  it("volta a selecionar depois de sair do campo", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    press(input);
    act(() => input.blur());
    press(input);
    expect(selection(input)).toEqual([0, 5]);
  });

  it("a volta de outro aplicativo ou aba não conta como novo foco", () => {
    const input = field({ defaultValue: "49,90", inputMode: "decimal" });
    act(() => input.focus());
    input.setSelectionRange(2, 2);
    // the window losing and regaining the focus: the field blurs and focuses while it stays the active element
    dispatch(input, new FocusEvent("focusout", { bubbles: true }));
    dispatch(input, new FocusEvent("focusin", { bubbles: true }));
    expect(selection(input)).toEqual([2, 2]);
    act(() => input.blur());
    act(() => input.focus());
    expect(selection(input)).toEqual([0, 5]);
  });

  it("um toque que não chegou a dar o foco não seleciona nem puxa o foco", () => {
    const input = field({ defaultValue: "12", inputMode: "numeric" });
    mouse(input, "mousedown");
    mouse(input, "mouseup");
    expect(document.activeElement).not.toBe(input);
    caretAtEnd(input);
    act(() => input.focus());
    expect(selection(input)).toEqual([0, 2]);
  });

  it("AC-5 focar e sair não muda o valor nem avisa mudança ao formulário", () => {
    const onChange = vi.fn();
    const input = field({
      defaultValue: "49,90",
      inputMode: "decimal",
      onChange,
    });
    press(input);
    act(() => input.blur());
    expect(input.value).toBe("49,90");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("campo vazio não muda", () => {
    const input = field({ inputMode: "numeric" });
    press(input);
    expect(input.value).toBe("");
    expect(selection(input)).toEqual([0, 0]);
  });

  it("continua chamando os avisos de foco e de ponteiro da tela", () => {
    const handlers = {
      onBlur: vi.fn(),
      onFocus: vi.fn(),
      onMouseDown: vi.fn(),
      onMouseUp: vi.fn(),
    };
    const input = field({
      defaultValue: "12",
      inputMode: "numeric",
      ...handlers,
    });
    press(input);
    act(() => input.blur());
    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
    expect(selection(input)).toEqual([0, 2]);
  });
});

describe("o que não é número", () => {
  it.each([
    ["CPF ou CNPJ, fora da regra pela peça", "numeric", false],
    ["texto", undefined, undefined],
    ["telefone", "tel", undefined],
    ["busca", "search", undefined],
    ["e-mail", "email", undefined],
  ] as const)(
    "AC-4 %s: o foco não seleciona",
    (_name, inputMode, selectOnFocus) => {
      const input = field({
        defaultValue: "123456",
        inputMode,
        selectOnFocus,
      });
      press(input);
      expect(selection(input)).toEqual([6, 6]);
      act(() => input.blur());
      input.setSelectionRange(3, 3);
      act(() => input.focus());
      expect(selection(input)).toEqual([3, 3]);
      expect(input.hasAttribute("selectonfocus")).toBe(false);
    }
  );
});
