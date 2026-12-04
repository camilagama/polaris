// @vitest-environment happy-dom
import { act, type ComponentProps, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { SearchField } from "@/ui/search-field";

const HINT = "Nome, código ou categoria do produto";
const ROOT_PX = 16;
const NARROW_PX = 14 * ROOT_PX;

type FieldProps = Partial<ComponentProps<typeof SearchField>>;

interface FakeObserver {
  callback: () => void;
  disconnect: Mock<() => void>;
  observe: Mock<(target: Element) => void>;
}

let groupWidth = 300;
let observers: FakeObserver[] = [];
let onValueChange: Mock<(value: string) => void>;
const cleanups: (() => void)[] = [];
let previousFontSize = "";

function installResizeObserver() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly record: FakeObserver;
      constructor(callback: () => void) {
        this.record = {
          callback,
          disconnect: vi.fn(),
          observe: vi.fn(),
        };
        observers.push(this.record);
      }
      observe(target: Element) {
        this.record.observe(target);
      }
      disconnect() {
        this.record.disconnect();
      }
    }
  );
}

function Harness({
  initial = "",
  ...props
}: FieldProps & { initial?: string }) {
  const [value, setValue] = useState(initial);
  const change = useCallback((next: string) => {
    onValueChange(next);
    setValue(next);
  }, []);
  return (
    <SearchField
      label="Buscar produto"
      onValueChange={change}
      placeholder={HINT}
      value={value}
      {...props}
    />
  );
}

function mount(props: FieldProps & { initial?: string } = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(<Harness {...props} />);
  });
  const unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
  cleanups.push(unmount);
  return { host, unmount };
}

function inputOf(host: HTMLElement): HTMLInputElement {
  const input = host.querySelector("input");
  if (!input) {
    throw new Error("o campo de busca não foi desenhado");
  }
  return input;
}

function clearButton(host: HTMLElement): HTMLButtonElement | null {
  return host.querySelector('button[aria-label="Limpar busca"]');
}

function hintOf(host: HTMLElement): HTMLParagraphElement | null {
  return host.querySelector("p");
}

function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  if (!setter) {
    throw new Error("o happy-dom não expõe o setter de value");
  }
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function resizeTo(width: number) {
  groupWidth = width;
  act(() => {
    for (const observer of observers) {
      observer.callback();
    }
  });
}

beforeEach(() => {
  groupWidth = 300;
  observers = [];
  onValueChange = vi.fn();
  previousFontSize = document.documentElement.style.fontSize;
  document.documentElement.style.fontSize = `${ROOT_PX}px`;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: groupWidth }) as DOMRect
  );
  installResizeObserver();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.fontSize = previousFontSize;
});

describe("SearchField: digitar", () => {
  it("SB-1: cada tecla entrega o texto inteiro e o campo é de busca, nomeado pelo label", () => {
    const { host } = mount();
    const input = inputOf(host);
    type(input, "c");
    type(input, "ca");
    expect(onValueChange.mock.calls).toEqual([["c"], ["ca"]]);
    expect(input.value).toBe("ca");
    expect(input.type).toBe("search");
    expect(input.getAttribute("enterkeyhint")).toBe("search");
    expect(input.getAttribute("data-swap-ignore")).toBe("");
    expect(input.getAttribute("aria-label")).toBe("Buscar produto");
  });
});

describe("SearchField: limpar", () => {
  it("SB-2: com texto o botão esvazia o campo uma vez, some e devolve o foco ao campo", () => {
    const { host } = mount({ initial: "camiseta" });
    const input = inputOf(host);
    const button = clearButton(host);
    expect(button).not.toBeNull();
    expect(document.activeElement).not.toBe(input);
    act(() => {
      button?.click();
    });
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("");
    expect(input.value).toBe("");
    expect(clearButton(host)).toBeNull();
    expect(document.activeElement).toBe(input);
  });

  it("SB-2: sem texto não há botão de limpar, e ele aparece ao digitar", () => {
    const { host } = mount();
    expect(clearButton(host)).toBeNull();
    type(inputOf(host), "a");
    expect(clearButton(host)).not.toBeNull();
  });
});

describe("SearchField: dica sob o campo estreito", () => {
  it("SB-3: abaixo de 14 rem o placeholder vira Buscar e a frase passa a uma linha ligada ao campo", () => {
    groupWidth = 200;
    const { host } = mount();
    const input = inputOf(host);
    const hint = hintOf(host);
    expect(input.placeholder).toBe("Buscar");
    expect(hint?.textContent).toBe(HINT);
    expect(hint?.id).toBeTruthy();
    expect(input.getAttribute("aria-describedby")).toBe(hint?.id);
  });

  it("SB-3: com folga o placeholder é a frase, sem linha e sem aria-describedby", () => {
    groupWidth = 300;
    const { host } = mount();
    const input = inputOf(host);
    expect(input.placeholder).toBe(HINT);
    expect(hintOf(host)).toBeNull();
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });

  it("SB-3: exatamente 14 rem não é estreito; 1 px a menos é", () => {
    groupWidth = NARROW_PX;
    const exact = mount();
    expect(inputOf(exact.host).placeholder).toBe(HINT);
    expect(hintOf(exact.host)).toBeNull();
    exact.unmount();

    groupWidth = NARROW_PX - 1;
    const below = mount();
    expect(inputOf(below.host).placeholder).toBe("Buscar");
    expect(hintOf(below.host)?.textContent).toBe(HINT);
  });

  it("SB-3: narrowBelowRem maior torna estreito o que antes cabia", () => {
    groupWidth = 300;
    const { host } = mount({ narrowBelowRem: 20 });
    expect(inputOf(host).placeholder).toBe("Buscar");
    expect(hintOf(host)?.textContent).toBe(HINT);
  });

  it("SB-3: o limiar acompanha o tamanho da letra da página", () => {
    groupWidth = 250;
    const normal = mount();
    expect(hintOf(normal.host)).toBeNull();
    normal.unmount();

    document.documentElement.style.fontSize = "20px";
    const { host } = mount();
    expect(inputOf(host).placeholder).toBe("Buscar");
    expect(hintOf(host)).not.toBeNull();
  });

  it("SB-3: sem placeholder, ou vazio, não há dica nem estreito", () => {
    groupWidth = 200;
    const none = mount({ placeholder: undefined });
    expect(hintOf(none.host)).toBeNull();
    expect(inputOf(none.host).hasAttribute("placeholder")).toBe(false);
    expect(inputOf(none.host).hasAttribute("aria-describedby")).toBe(false);
    none.unmount();

    const empty = mount({ placeholder: "" });
    expect(hintOf(empty.host)).toBeNull();
    expect(inputOf(empty.host).getAttribute("placeholder")).toBe("");
    expect(inputOf(empty.host).hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("SearchField: ResizeObserver", () => {
  it("SB-4: observa o grupo do campo ao montar", () => {
    const { host } = mount();
    expect(observers).toHaveLength(1);
    expect(observers[0]?.observe).toHaveBeenCalledTimes(1);
    expect(observers[0]?.observe).toHaveBeenCalledWith(
      inputOf(host).parentElement
    );
  });

  it("SB-4: estreitar o grupo faz a dica aparecer e alargar a tira", () => {
    groupWidth = 300;
    const { host } = mount();
    expect(hintOf(host)).toBeNull();
    resizeTo(200);
    expect(hintOf(host)?.textContent).toBe(HINT);
    expect(inputOf(host).placeholder).toBe("Buscar");
    resizeTo(300);
    expect(hintOf(host)).toBeNull();
    expect(inputOf(host).placeholder).toBe(HINT);
  });

  it("SB-4: desmontar desconecta o observador", () => {
    const { unmount } = mount();
    expect(observers[0]?.disconnect).not.toHaveBeenCalled();
    unmount();
    expect(observers[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("SB-4: sem ResizeObserver no ambiente monta sem lançar, não cria observador e mede", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    groupWidth = 200;
    const { host } = mount();
    expect(observers).toHaveLength(0);
    expect(inputOf(host).placeholder).toBe("Buscar");
    expect(hintOf(host)).not.toBeNull();
  });
});

describe("SearchField: aria-describedby", () => {
  it("SB-5: o da tela vale sozinho quando largo e some quando não há nenhum", () => {
    groupWidth = 300;
    const withScreen = mount({ "aria-describedby": "x" });
    expect(inputOf(withScreen.host).getAttribute("aria-describedby")).toBe("x");
    withScreen.unmount();

    const without = mount();
    expect(inputOf(without.host).hasAttribute("aria-describedby")).toBe(false);
  });

  it("SB-5: estreito, o da tela vem primeiro e o id da dica depois", () => {
    groupWidth = 200;
    const { host } = mount({ "aria-describedby": "x" });
    const hintId = hintOf(host)?.id;
    expect(hintId).toBeTruthy();
    expect(inputOf(host).getAttribute("aria-describedby")).toBe(`x ${hintId}`);
  });
});

describe("SearchField: o que a tela passa", () => {
  it("SB-6: autoComplete da tela vence o padrão off, e sem ele é off", () => {
    const on = mount({ autoComplete: "on" });
    expect(inputOf(on.host).getAttribute("autocomplete")).toBe("on");
    on.unmount();

    const standard = mount();
    expect(inputOf(standard.host).getAttribute("autocomplete")).toBe("off");
  });

  it("SB-6: name, maxLength, disabled e id chegam ao campo", () => {
    const { host } = mount({
      disabled: true,
      id: "busca-produtos",
      maxLength: 40,
      name: "q",
    });
    const input = inputOf(host);
    expect(input.name).toBe("q");
    expect(input.maxLength).toBe(40);
    expect(input.disabled).toBe(true);
    expect(input.id).toBe("busca-produtos");
  });

  it("SB-6: um aria-label que escape do tipo não vence o label", () => {
    const sneaky = { "aria-label": "Outro nome" } as never;
    const { host } = mount(sneaky);
    expect(inputOf(host).getAttribute("aria-label")).toBe("Buscar produto");
  });
});
