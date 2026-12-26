// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Calendar } from "@/ui/calendar";
import { parseIsoDate } from "@/ui/date-values";

/** The first test of the file waits for date-fns and react-day-picker, slow on a small machine. */
vi.setConfig({ testTimeout: 20_000 });

const at = (iso: string) => parseIsoDate(iso) as Date;
const OCTOBER_24 = at("2026-10-24");
const REASON = "Só até hoje";

let unmount: (() => void) | null = null;

afterEach(() => {
  unmount?.();
  unmount = null;
  document.body.replaceChildren();
});

function render(node: ReactNode) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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
  document.querySelector<HTMLButtonElement>(
    `button[data-day="${iso}"]`
  ) as HTMLButtonElement;
const focusedDay = () => document.activeElement?.getAttribute("data-day");
const daysWith = (attribute: string) =>
  [...document.querySelectorAll(`button[${attribute}]`)].map((element) =>
    element.getAttribute("data-day")
  );
const reasonLine = () =>
  [...document.querySelectorAll("p")].find(
    (element) => element.textContent === REASON
  ) as HTMLElement;
const reasonShown = () => !reasonLine().classList.contains("invisible");

function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key })
    );
  });
}

describe("o teclado no mês", () => {
  it("as setas levam o foco ao dia vizinho e à mesma coluna da outra semana", () => {
    render(
      <Calendar defaultMonth={OCTOBER_24} mode="single" today={OCTOBER_24} />
    );
    act(() => day("2026-10-14").focus());
    press("ArrowRight");
    expect(focusedDay()).toBe("2026-10-15");
    press("ArrowDown");
    expect(focusedDay()).toBe("2026-10-22");
    press("ArrowLeft");
    expect(focusedDay()).toBe("2026-10-21");
  });
});

describe("o que cada dia mostra", () => {
  it("só o dia de hoje da loja sai marcado como hoje", () => {
    render(
      <Calendar defaultMonth={OCTOBER_24} mode="single" today={OCTOBER_24} />
    );
    expect(daysWith("data-today")).toEqual(["2026-10-24"]);
  });

  it("os dias dos meses vizinhos saem marcados como de fora, e os do mês não", () => {
    render(
      <Calendar defaultMonth={OCTOBER_24} mode="single" today={OCTOBER_24} />
    );
    const outside = daysWith("data-outside");
    expect(outside).toContain("2026-09-30");
    expect(outside).toContain("2026-11-01");
    expect(outside.filter((iso) => iso?.startsWith("2026-10"))).toEqual([]);
  });

  it("no período, o primeiro e o último dia saem marcados como pontas, cada um a sua", () => {
    render(
      <Calendar
        defaultMonth={OCTOBER_24}
        mode="range"
        selected={{ from: at("2026-10-05"), to: at("2026-10-09") }}
        today={OCTOBER_24}
      />
    );
    expect(daysWith("data-range-start")).toEqual(["2026-10-05"]);
    expect(daysWith("data-range-end")).toEqual(["2026-10-09"]);
  });

  it("o mês tem sempre seis semanas, e o painel não muda de altura ao trocar de mês", () => {
    // February 2026 starts on a Sunday and fills four weeks exactly
    render(
      <Calendar
        defaultMonth={at("2026-02-01")}
        mode="single"
        today={OCTOBER_24}
      />
    );
    expect(document.querySelectorAll("tbody tr")).toHaveLength(6);
  });
});

describe("o motivo do dia desligado à vista", () => {
  const draw = () =>
    render(
      <>
        <Calendar
          defaultMonth={OCTOBER_24}
          disabled={{ after: OCTOBER_24 }}
          disabledReason={REASON}
          mode="single"
          today={OCTOBER_24}
        />
        <button id="outro" type="button">
          Outro controle
        </button>
      </>
    );

  it("aparece com o foco num dia desligado e some quando o foco sai do mês", () => {
    draw();
    act(() => day("2026-10-27").focus());
    expect(reasonShown()).toBe(true);

    act(() => document.getElementById("outro")?.focus());
    expect(reasonShown()).toBe(false);
  });

  it("não aparece com o foco num dia que vale", () => {
    draw();
    act(() => day("2026-10-20").focus());
    expect(focusedDay()).toBe("2026-10-20");
    expect(reasonShown()).toBe(false);
  });
});
