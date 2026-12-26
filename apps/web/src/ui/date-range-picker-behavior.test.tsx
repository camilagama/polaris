// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateRangePanel, DateRangePicker } from "@/ui/date-range-picker";

/** The store's day of every case; the device's clock is set months later, so a date taken from it shows. */
const STORE_DAY = "2026-03-10";
const DEVICE_NOW = new Date(2026, 9, 24, 12);
/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
// the first editor of a period in the file waits for that load too
vi.setConfig({ testTimeout: 20_000 });

let unmount: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers({ now: DEVICE_NOW, toFake: ["Date"] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
  vi.useRealTimers();
});

function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(node));
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
}

const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`);

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === name
  );
  if (!found) {
    throw new Error(`Não achei ${name}`);
  }
  return found;
}

/** Waits for the month to be drawn: the calendar is a chunk of its own. */
async function month(iso: string) {
  await vi.waitFor(
    async () => {
      await act(async () => undefined);
      if (!day(iso)) {
        throw new Error("o calendário ainda não chegou");
      }
    },
    { timeout: SLOW_IMPORT }
  );
}

const touch = (element: HTMLElement | null) => act(() => element?.click());
const off = (iso: string) => day(iso)?.getAttribute("aria-disabled");
const dayName = (iso: string) => day(iso)?.getAttribute("aria-label") ?? "";
const pressedShortcuts = () =>
  [
    ...document.querySelectorAll('button[data-preset][aria-pressed="true"]'),
  ].map((element) => element.textContent);
const statusSentence = () =>
  document.querySelector('p[aria-live="polite"]')?.textContent;
const popup = () => document.querySelector<HTMLElement>('[role="dialog"]');
const trigger = () =>
  document.querySelector<HTMLButtonElement>(
    'button[data-slot="popover-trigger"]'
  ) as HTMLButtonElement;

describe("o painel do período", () => {
  it("abre no mês em que o período começa, com o começo e o fim marcados", async () => {
    render(
      <DateRangePanel
        onCommit={vi.fn()}
        today={STORE_DAY}
        value={{ from: "2025-07-05", to: "2025-07-09" }}
      />
    );
    await month("2025-07-05");
    expect(dayName("2025-07-05")).toContain("início do período");
    expect(dayName("2025-07-05")).not.toContain("fim do período");
    expect(dayName("2025-07-09")).toContain("fim do período");
  });

  it("o segundo toque fecha o período e o entrega", async () => {
    const commit = vi.fn();
    render(<DateRangePanel onCommit={commit} today={STORE_DAY} value={null} />);
    await month("2026-03-05");
    touch(day("2026-03-05"));
    expect(commit).not.toHaveBeenCalled();
    touch(day("2026-03-09"));
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      { from: "2026-03-05", to: "2026-03-09" },
      undefined
    );
  });

  it("com o primeiro dia marcado, o limite deixa o último dia permitido e desliga o seguinte", async () => {
    render(
      <DateRangePanel
        onCommit={vi.fn()}
        span={{ days: 5, reason: "Escolha até 5 dias" }}
        today={STORE_DAY}
        value={null}
      />
    );
    await month("2026-03-05");
    touch(day("2026-03-05"));
    expect(off("2026-03-09")).toBeNull();
    expect(off("2026-03-10")).toBe("true");
  });

  it("com um período já fechado, o limite não desliga dia nenhum: o toque começa outro", async () => {
    render(
      <DateRangePanel
        onCommit={vi.fn()}
        span={{ days: 5, reason: "Escolha até 5 dias" }}
        today={STORE_DAY}
        value={{ from: "2026-03-02", to: "2026-03-03" }}
      />
    );
    await month("2026-03-02");
    expect(off("2026-03-20")).toBeNull();
    expect(
      document.querySelectorAll('button[data-day][aria-disabled="true"]')
    ).toHaveLength(0);
  });

  it("sem atalho marcado pela tela, nenhum fica marcado, mesmo que o período seja o de um deles", () => {
    render(
      <DateRangePanel
        onCommit={vi.fn()}
        pressed={null}
        today={STORE_DAY}
        value={{ from: "2026-03-01", to: "2026-03-31" }}
      />
    );
    expect(pressedShortcuts()).toEqual([]);
  });

  it("numa tela sem dias futuros, 'Este mês' fica marcado quando o período termina hoje", () => {
    render(
      <DateRangePanel
        endsToday
        onCommit={vi.fn()}
        today={STORE_DAY}
        value={{ from: "2026-03-01", to: STORE_DAY }}
      />
    );
    expect(pressedShortcuts()).toEqual(["Este mês"]);
  });

  it("Limpar tira a marca do calendário, entrega nenhum período e deixa o foco no primeiro atalho", async () => {
    const commit = vi.fn();
    render(
      <DateRangePanel
        onCommit={commit}
        today={STORE_DAY}
        value={{ from: "2026-03-05", to: "2026-03-09" }}
      />
    );
    await month("2026-03-05");
    expect(dayName("2026-03-05")).toContain("selecionado");
    expect(dayName("2026-03-09")).toContain("selecionado");
    const clear = button("Limpar");
    act(() => clear.focus());
    touch(clear);
    expect(commit).toHaveBeenCalledExactlyOnceWith(null, undefined);
    expect(dayName("2026-03-05")).not.toContain("selecionado");
    expect(dayName("2026-03-09")).not.toContain("selecionado");
    expect(document.activeElement).toBe(
      document.querySelector("button[data-preset]")
    );
  });

  it("só com o primeiro dia marcado, Limpar já aparece e desfaz a marca", async () => {
    render(
      <DateRangePanel onCommit={vi.fn()} today={STORE_DAY} value={null} />
    );
    await month("2026-03-05");
    expect(button("Limpar").classList.contains("invisible")).toBe(true);
    touch(day("2026-03-05"));
    expect(button("Limpar").classList.contains("invisible")).toBe(false);
    expect(dayName("2026-03-05")).toContain("selecionado");
    touch(button("Limpar"));
    expect(statusSentence()).toBe("");
    expect(dayName("2026-03-05")).not.toContain("selecionado");
  });

  it("sem conexão, o atalho desligado não entrega nada e o ligado entrega", () => {
    const commit = vi.fn();
    render(
      <DateRangePanel
        onCommit={commit}
        only={{ reason: "Sem conexão.", shortcuts: ["este-mes"] }}
        today={STORE_DAY}
        value={null}
      />
    );
    touch(button("7 dias"));
    expect(commit).not.toHaveBeenCalled();
    touch(button("Este mês"));
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      { from: "2026-03-01", to: "2026-03-31" },
      "este-mes"
    );
  });
});

describe("o seletor de período", () => {
  it("sem conexão, o seletor não deixa escolher um atalho fora dos permitidos", () => {
    const change = vi.fn();
    render(
      <DateRangePicker
        label="Período"
        only={{ reason: "Sem conexão.", shortcuts: ["este-mes"] }}
        onValueChange={change}
        today={STORE_DAY}
        value={null}
      />
    );
    touch(trigger());
    touch(button("7 dias"));
    expect(change).not.toHaveBeenCalled();
    expect(popup()).not.toBeNull();
  });

  it("os atalhos contam do dia da loja, não do dia do aparelho", () => {
    const change = vi.fn();
    render(
      <DateRangePicker
        label="Período"
        onValueChange={change}
        today={STORE_DAY}
        value={null}
      />
    );
    touch(trigger());
    touch(button("Hoje"));
    expect(change).toHaveBeenCalledExactlyOnceWith(
      { from: STORE_DAY, to: STORE_DAY },
      "hoje"
    );
  });

  it("um período invertido vale como nenhum no botão", () => {
    render(
      <DateRangePicker
        label="Período"
        onValueChange={vi.fn()}
        today={STORE_DAY}
        value={{ from: "2026-03-09", to: "2026-03-05" }}
      />
    );
    expect(trigger().textContent).toBe("Escolher período");
    expect(trigger().getAttribute("aria-label")).toBe(
      "Período, Escolher período"
    );
  });

  it("desligado, o botão não abre o editor", () => {
    render(
      <DateRangePicker
        disabled
        label="Período"
        onValueChange={vi.fn()}
        today={STORE_DAY}
        value={null}
      />
    );
    touch(trigger());
    expect(popup()).toBeNull();
  });

  it("reaberto enquanto ainda saía, o editor esquece o primeiro dia que ficou marcado", async () => {
    render(
      <DateRangePicker
        label="Período"
        onValueChange={vi.fn()}
        today={STORE_DAY}
        value={null}
      />
    );
    touch(trigger());
    await month("2026-03-05");
    touch(day("2026-03-05"));
    expect(statusSentence()).toBe("Início 05/03. Escolha o último dia.");
    expect(dayName("2026-03-05")).toContain("selecionado");
    const leaving = popup() as HTMLElement;
    // o navegador mantém o popover na tela até a animação de saída acabar; o happy-dom não anima
    Object.defineProperty(leaving, "getAnimations", {
      configurable: true,
      value: () => [
        {
          finished: new Promise(() => undefined),
          pending: false,
          playState: "running",
        },
      ],
    });
    touch(trigger());
    expect(leaving.isConnected).toBe(true);
    touch(trigger());
    await month("2026-03-05");
    expect(statusSentence()).toBe("");
    expect(dayName("2026-03-05")).not.toContain("selecionado");
  });
});
