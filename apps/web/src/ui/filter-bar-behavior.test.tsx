// @vitest-environment happy-dom
import { act, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { FilterBar } from "@/ui/filter-bar";
import {
  type FilterField,
  type FilterRule,
  TOGGLE_ON,
} from "@/ui/filter-bar-model";

/** The store's day of the period field; the device's clock is set months later, so a date taken from it shows. */
const STORE_DAY = "2026-03-10";
const DEVICE_NOW = new Date(2026, 9, 24, 12);
/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
// the first editor of a period in the file waits for that load too
vi.setConfig({ testTimeout: 20_000 });

const FIELDS: FilterField[] = [
  {
    endsToday: true,
    id: "periodo",
    label: "Período",
    today: STORE_DAY,
    type: "date-range",
  },
  {
    id: "situacao",
    label: "Situação",
    options: [
      { label: "Paga", value: "paga" },
      { label: "Cancelada", value: "cancelada" },
    ],
    type: "select",
  },
  { id: "cliente", label: "Cliente", type: "text" },
  {
    id: "arquivados",
    label: "Incluir arquivados",
    pillText: "Arquivados incluídos",
    type: "toggle",
  },
];

const PERIOD: FilterRule = {
  fieldId: "periodo",
  value: { from: "2026-03-02", to: "2026-03-05" },
};
const PAID: FilterRule = { fieldId: "situacao", value: "paga" };
const CLIENT: FilterRule = { fieldId: "cliente", value: "Maria" };
const ARCHIVED: FilterRule = { fieldId: "arquivados", value: TOGGLE_ON };
const PERIOD_PILL = "Período: 02/03 a 05/03, editar";

const originalMatchMedia = window.matchMedia;
const sizeListeners = new Set<() => void>();
let phone = false;
let frames: FrameRequestCallback[] = [];
let applied: FilterRule[][] = [];
let unmount: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers({ now: DEVICE_NOW, toFake: ["Date"] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  phone = false;
  applied = [];
  frames = [];
  Reflect.set(window, "matchMedia", (query: string) => ({
    addEventListener: (_type: string, listener: () => void) =>
      sizeListeners.add(listener),
    get matches() {
      // movimento reduzido: a camada animada das pílulas não entra nestes casos
      return query === PHONE_QUERY
        ? phone
        : query === "(prefers-reduced-motion: reduce)";
    },
    media: query,
    removeEventListener: (_type: string, listener: () => void) =>
      sizeListeners.delete(listener),
  }));
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
    frames.push(frame);
    return frames.length;
  });
});

afterEach(() => {
  unmount?.();
  unmount = null;
  sizeListeners.clear();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.set(window, "matchMedia", originalMatchMedia);
});

function Harness({ initial }: { initial: FilterRule[] }) {
  const [rules, setRules] = useState(initial);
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

function mount(initial: FilterRule[]) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<Harness initial={initial} />));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
}

function named(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("button")].find(
    (element) =>
      element.getAttribute("aria-label") === name ||
      element.textContent?.trim() === name
  );
}

function button(name: string): HTMLElement {
  const found = named(name);
  if (!found) {
    throw new Error(`Não achei ${name}`);
  }
  return found;
}

function item(text: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role^="menuitem"]'),
  ].find((element) => element.textContent?.startsWith(text));
  if (!found) {
    throw new Error(`O menu não tem ${text}`);
  }
  return found;
}

/** One turn: the animation frames the bar and Base UI asked for, then what they left pending. */
function turn() {
  return act(async () => {
    for (const frame of frames.splice(0)) {
      frame(0);
    }
    await new Promise((resolve) => setImmediate(resolve));
  });
}

/** Lets the popups settle: a popup closes, then gives the focus back on a later frame. */
async function settle() {
  await turn();
  await turn();
  await turn();
}

async function press(element: HTMLElement) {
  act(() => element.focus());
  act(() => element.click());
  await settle();
}

async function pressEscape() {
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
    );
  });
  await settle();
}

const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`);
const dayName = (iso: string) => day(iso)?.getAttribute("aria-label") ?? "";
const dialog = () => document.querySelector('[role="dialog"]');
const menu = () => document.querySelector('[role="menu"]');

async function month() {
  await vi.waitFor(
    async () => {
      await settle();
      if (!day("2026-03-02")) {
        throw new Error("o calendário ainda não chegou");
      }
    },
    { timeout: SLOW_IMPORT }
  );
}

describe("o editor de uma escolha", () => {
  it("vem com a opção atual marcada", async () => {
    mount([PAID]);
    await press(button("Situação: Paga, editar"));
    expect(button("Paga").getAttribute("aria-pressed")).toBe("true");
    expect(button("Cancelada").getAttribute("aria-pressed")).toBe("false");
  });
});

describe.each([
  ["no computador", false],
  ["no celular", true],
])("o editor do período %s", (_name, onPhone) => {
  beforeEach(() => {
    phone = onPhone;
  });

  it("abre com o período do filtro marcado", async () => {
    mount([PERIOD]);
    await press(button(PERIOD_PILL));
    await month();
    expect(dayName("2026-03-02")).toContain("início do período");
    expect(dayName("2026-03-05")).toContain("fim do período");
  });

  it("'Este mês' aplica na hora, até o hoje da loja, e fecha", async () => {
    mount([PERIOD]);
    await press(button(PERIOD_PILL));
    await press(button("Este mês"));
    expect(applied).toEqual([
      [{ fieldId: "periodo", value: { from: "2026-03-01", to: STORE_DAY } }],
    ]);
    expect(dialog()).toBeNull();
  });
});

describe("o Aplicar do período no celular", () => {
  beforeEach(() => {
    phone = true;
  });

  it("não aparece enquanto nada foi mexido", async () => {
    mount([PERIOD]);
    await press(button(PERIOD_PILL));
    await month();
    expect(named("Cancelar")).toBeDefined();
    expect(named("Aplicar")).toBeUndefined();
  });

  it("com só o primeiro dia fica desligado, diz o que falta e não aplica o período velho", async () => {
    mount([PERIOD]);
    await press(button(PERIOD_PILL));
    await month();
    await press(day("2026-03-07") as HTMLElement);
    const apply = button("Aplicar");
    expect(apply.getAttribute("aria-disabled")).toBe("true");
    const reason = apply.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toBe(
      "Início 07/03. Escolha o último dia."
    );
    await press(apply);
    expect(applied).toEqual([]);
    expect(dialog()).not.toBeNull();

    await press(day("2026-03-09") as HTMLElement);
    expect(button("Aplicar").getAttribute("aria-disabled")).toBeNull();
    await press(button("Aplicar"));
    expect(applied).toEqual([
      [
        {
          fieldId: "periodo",
          value: { from: "2026-03-07", to: "2026-03-09" },
        },
      ],
    ]);
  });
});

describe("o foco", () => {
  it("cancelar um filtro recém-escolhido no celular leva o foco a Filtrar", async () => {
    phone = true;
    mount([]);
    await press(button("Filtrar"));
    await press(item("Cliente"));
    expect(dialog()).not.toBeNull();
    await press(button("Cancelar"));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button("Filtrar"));
  });

  it("Escape no editor de um filtro que já existe devolve o foco à pílula", async () => {
    mount([CLIENT]);
    const pill = button("Cliente: Maria, editar");
    await press(pill);
    await pressEscape();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(pill);
  });

  it("depois de escolher um filtro pelo menu, fechar o menu sem escolher ainda devolve o foco a Filtrar", async () => {
    mount([]);
    await press(button("Filtrar"));
    await press(item("Cliente"));
    await pressEscape();
    await press(button("Filtrar"));
    expect(menu()).not.toBeNull();
    await pressEscape();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button("Filtrar"));
  });
});

describe("o menu Filtrar", () => {
  it("o interruptor ligado aparece marcado, e tocar nele desliga o filtro", async () => {
    mount([ARCHIVED]);
    await press(button("Filtrar"));
    const archived = item("Incluir arquivados");
    expect(archived.getAttribute("aria-checked")).toBe("true");
    await press(archived);
    expect(applied).toEqual([[]]);
    expect(named("Tirar o filtro Arquivados incluídos")).toBeUndefined();
  });

  it("um campo já usado não se escolhe de novo: o menu segue aberto e nenhum editor abre", async () => {
    mount([CLIENT]);
    await press(button("Filtrar"));
    const used = item("Cliente");
    expect(used.getAttribute("aria-disabled")).toBe("true");
    await press(used);
    expect(menu()).not.toBeNull();
    expect(dialog()).toBeNull();
  });
});

describe("a janela que cruza os 760 px", () => {
  it("fecha o editor aberto em vez de trocá-lo por outro", async () => {
    mount([CLIENT]);
    await press(button("Cliente: Maria, editar"));
    expect(dialog()).not.toBeNull();
    phone = true;
    act(() => {
      for (const listener of sizeListeners) {
        listener();
      }
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(applied).toEqual([]);
  });
});
