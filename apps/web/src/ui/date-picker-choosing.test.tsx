// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatePicker } from "@/ui/date-picker";

/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
vi.setConfig({ testTimeout: 20_000 });

const TODAY = "2026-10-24";
const LABEL = "Data da despesa";
const REASON = "Fora do prazo da loja";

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

const trigger = () =>
  document.querySelector<HTMLButtonElement>(
    'button[data-slot="popover-trigger"]'
  ) as HTMLButtonElement;
const popup = () => document.querySelector<HTMLElement>('[role="dialog"]');
const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(
    `button[data-day="${iso}"]`
  ) as HTMLButtonElement;
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (element) =>
      element.textContent?.trim() === name ||
      element.getAttribute("aria-label") === name
  ) as HTMLButtonElement;
const shownMonth = () =>
  document.querySelector('[data-slot="calendar"] [role="status"]')?.textContent;
const touch = (element: HTMLElement) => act(() => element.click());

async function until(check: () => unknown) {
  await vi.waitFor(
    async () => {
      await act(async () => undefined);
      if (!check()) {
        throw new Error("ainda não");
      }
    },
    { timeout: SLOW_IMPORT }
  );
}

async function open() {
  touch(trigger());
  await until(() => document.querySelector("button[data-day]"));
}

describe("a data que a tela passa", () => {
  it("uma data que não existe mostra o campo vazio, nunca a data impossível", () => {
    render(
      <DatePicker
        label={LABEL}
        onValueChange={vi.fn()}
        today={TODAY}
        value="2026-02-30"
      />
    );
    expect(trigger().textContent).toBe("Escolher data");
    expect(trigger().getAttribute("aria-label")).toBe(
      `${LABEL}, Escolher data`
    );
  });
});

describe("o toque num dia", () => {
  it("entrega o dia e fecha o mês", async () => {
    const change = vi.fn();
    render(
      <DatePicker
        label={LABEL}
        onValueChange={change}
        today={TODAY}
        value={null}
      />
    );
    await open();
    touch(day("2026-10-20"));
    expect(change).toHaveBeenCalledExactlyOnceWith("2026-10-20");
    await until(() => !popup());
    expect(popup()).toBeNull();
  });

  it("no dia já escolhido também entrega o dia e fecha, sem apagar a data", async () => {
    const change = vi.fn();
    render(
      <DatePicker
        label={LABEL}
        onValueChange={change}
        today={TODAY}
        value="2026-10-20"
      />
    );
    await open();
    touch(day("2026-10-20"));
    expect(change).toHaveBeenCalledExactlyOnceWith("2026-10-20");
    await until(() => !popup());
    expect(popup()).toBeNull();
  });
});

describe("o mês que abre quando hoje está fora dos dias permitidos", () => {
  it("antes do primeiro dia permitido, abre no mês dele", async () => {
    render(
      <DatePicker
        disabledReason={REASON}
        label={LABEL}
        min="2026-12-10"
        onValueChange={vi.fn()}
        today={TODAY}
        value={null}
      />
    );
    await open();
    expect(shownMonth()).toBe("Dezembro de 2026");
  });

  it("depois do último dia permitido, abre no mês dele", async () => {
    render(
      <DatePicker
        disabledReason={REASON}
        label={LABEL}
        max="2026-08-15"
        onValueChange={vi.fn()}
        today={TODAY}
        value={null}
      />
    );
    await open();
    expect(shownMonth()).toBe("Agosto de 2026");
  });
});

describe("'Hoje' quando hoje está fora dos dias permitidos", () => {
  it.each([
    ["antes do primeiro", { min: "2026-12-10" }],
    ["depois do último", { max: "2026-08-15" }],
  ])(
    "%s dia permitido fica desligado e não escolhe nada",
    async (_name, limit) => {
      const change = vi.fn();
      render(
        <DatePicker
          {...limit}
          disabledReason={REASON}
          label={LABEL}
          onValueChange={change}
          today={TODAY}
          value={null}
        />
      );
      await open();
      expect(button("Hoje").getAttribute("aria-disabled")).toBe("true");
      touch(button("Hoje"));
      expect(change).not.toHaveBeenCalled();
      expect(popup()).not.toBeNull();
    }
  );

  it("o motivo aparece uma vez só, mesmo com o foco num dia desligado", async () => {
    render(
      <DatePicker
        disabledReason={REASON}
        label={LABEL}
        max="2026-08-15"
        onValueChange={vi.fn()}
        today={TODAY}
        value={null}
      />
    );
    await open();
    act(() => day("2026-08-20").focus());
    expect(document.activeElement).toBe(day("2026-08-20"));
    const inView = [...document.querySelectorAll("p")].filter(
      (element) =>
        element.textContent === REASON &&
        !element.classList.contains("hidden") &&
        !element.classList.contains("invisible")
    );
    expect(inView).toHaveLength(1);
  });
});

describe("o campo reaberto enquanto ainda saía", () => {
  it("volta ao mês da data escolhida, não ao mês em que a pessoa estava olhando", async () => {
    render(
      <DatePicker
        label={LABEL}
        onValueChange={vi.fn()}
        today={TODAY}
        value="2026-10-20"
      />
    );
    await open();
    touch(button("Próximo mês"));
    expect(shownMonth()).toBe("Novembro de 2026");
    const leaving = popup() as HTMLElement;
    // the browser keeps the popover until the exit animation ends; happy-dom does not animate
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
    await until(() => shownMonth() === "Outubro de 2026");
    expect(shownMonth()).toBe("Outubro de 2026");
  });
});
