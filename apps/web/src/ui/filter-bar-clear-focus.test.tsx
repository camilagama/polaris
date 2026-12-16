// @vitest-environment happy-dom
import { act, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { FilterBar } from "@/ui/filter-bar";
import type { FilterField, FilterRule } from "@/ui/filter-bar-model";

const FIELDS: FilterField[] = [
  { id: "cliente", label: "Cliente", type: "text" },
];
const CLIENT: FilterRule = { fieldId: "cliente", value: "Maria Souza" };

const mounted: (() => void)[] = [];
let applied: FilterRule[][] = [];
const originalMatchMedia = window.matchMedia;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function stubMedia(phone: boolean) {
  Reflect.set(window, "matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    // movimento reduzido: a camada animada das pílulas nunca é pedida, e a saída da pílula não depende de animação
    matches: query === PHONE_QUERY ? phone : query === REDUCED_MOTION_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
}

function Harness() {
  const [rules, setRules] = useState<FilterRule[]>([CLIENT]);
  const change = useCallback((next: FilterRule[]) => {
    applied.push(next);
    setRules(next);
  }, []);
  return (
    <FilterBar
      fields={FIELDS}
      label="Filtrar vendas"
      onChange={change}
      value={rules}
    />
  );
}

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<Harness />));
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
}

function byName(name: string, scope: ParentNode = document) {
  const found = [...scope.querySelectorAll("button, input")].find(
    (element) =>
      element.getAttribute("aria-label") === name ||
      element.textContent?.trim() === name
  );
  if (!found) {
    throw new Error(`Não achei ${name}`);
  }
  return found as HTMLButtonElement | HTMLInputElement;
}

function openEditor() {
  act(() => byName("Cliente: Maria Souza, editar").click());
}

beforeEach(() => {
  applied = [];
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Reflect.set(window, "matchMedia", originalMatchMedia);
});

describe("Limpar do campo de texto no celular", () => {
  beforeEach(() => stubMedia(true));

  it("esvazia o campo e o foco fica nele, com o diálogo aberto e nada aplicado", () => {
    mount();
    openEditor();
    const field = byName("Cliente") as HTMLInputElement;
    expect(field.value).toBe("Maria Souza");

    const clear = byName("Limpar");
    act(() => clear.focus());
    act(() => {
      clear.click();
      // o navegador solta o foco do botão que sai da página; o happy-dom não
      clear.blur();
    });

    const after = byName("Cliente") as HTMLInputElement;
    expect(after.value).toBe("");
    expect(document.activeElement).toBe(after);
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    expect(applied).toEqual([]);
    expect(() => byName("Limpar")).toThrow();
  });

  it("Aplicar depois de Limpar tira o filtro", () => {
    mount();
    openEditor();
    act(() => byName("Limpar").click());
    act(() => byName("Aplicar").click());
    expect(applied).toEqual([[]]);
  });
});

describe("Limpar do editor do computador", () => {
  beforeEach(() => stubMedia(false));

  it("aplica, fecha o editor e leva o foco a Filtrar", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
      frame(0);
      return 0;
    });
    mount();
    openEditor();
    act(() => byName("Limpar").click());
    expect(applied).toEqual([[]]);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(byName("Filtrar"));
  });
});
