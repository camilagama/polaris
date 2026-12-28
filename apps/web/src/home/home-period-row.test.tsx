// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Period } from "../dashboard/result-period";
import type { HomeSelection } from "./home-period";
import { HomePeriodNotes, HomePeriodPicker } from "./home-period-row";

/** The period of the Início as the person meets it: the button, the panel it opens and the line under the actions. */

const TODAY = "2026-10-23";
const LAST_MONTH: Period = { from: "2026-09-01", to: "2026-09-30" };
const CHOSE_LAST_MONTH: HomeSelection = { custom: null, preset: "last-month" };
const OFFLINE_REASON = "Sem conexão. Só dá para ver este mês e o anterior.";
const PICKER_BUTTON = /^Período: /;
/** The first load of the real calendar module is slow on a small machine. */
const SLOW_IMPORT = 10_000;
vi.setConfig({ testTimeout: 20_000 });

const onCustom = vi.fn<(period: Period) => void>();
const onPreset = vi.fn<(preset: string) => void>();

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 9, 23, 12), toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  onCustom.mockReset();
  onPreset.mockReset();
  vi.useRealTimers();
});

function picker(
  overrides: Partial<Parameters<typeof HomePeriodPicker>[0]> = {}
) {
  render(
    <HomePeriodPicker
      disabled={false}
      offline={false}
      onCustom={onCustom}
      onPreset={onPreset}
      period={LAST_MONTH}
      selection={CHOSE_LAST_MONTH}
      today={TODAY}
      {...overrides}
    />
  );
}

const trigger = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: PICKER_BUTTON });
const shortcut = (name: string) => screen.getByRole("button", { name });
const day = (iso: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`);

/** Opens the panel and waits for the month, a chunk of its own. */
async function openOn(iso: string) {
  act(() => {
    fireEvent.click(trigger());
  });
  await vi.waitFor(
    async () => {
      await act(async () => undefined);
      expect(day(iso)).not.toBeNull();
    },
    { timeout: SLOW_IMPORT }
  );
}

/** What the screen reader reads after the name of a shortcut that is off. */
const reasonOf = (name: string) =>
  document.getElementById(
    shortcut(name).getAttribute("aria-describedby") ?? ""
  )?.textContent ?? null;

const press = (element: Element | null) =>
  act(() => {
    fireEvent.click(element as Element);
  });

describe("Início, o seletor de período", () => {
  it("o botão diz o período que está valendo", () => {
    picker();
    expect(trigger().getAttribute("aria-label")).toBe(
      "Período: 01/09 a 30/09, editar"
    );
  });

  it("um período de outro ano é dito com o ano", () => {
    picker({
      period: { from: "2025-03-01", to: "2025-03-31" },
      selection: {
        custom: { from: "2025-03-01", to: "2025-03-31" },
        preset: "custom",
      },
    });
    expect(trigger().getAttribute("aria-label")).toBe(
      "Período: 01/03/2025 a 31/03/2025, editar"
    );
  });

  it.each([
    { disabled: true, offline: false },
    { disabled: true, offline: true },
    { disabled: false, offline: false },
    { disabled: false, offline: true },
  ])(
    "desligado só quando não há números ($disabled), com ou sem conexão (sem conexão: $offline)",
    ({ disabled, offline }) => {
      picker({ disabled, offline });
      expect(trigger().disabled).toBe(disabled);
    }
  );

  it("o painel marca o período escolhido, e não outro", async () => {
    picker();
    await openOn("2026-09-01");
    expect(shortcut("Mês passado").getAttribute("aria-pressed")).toBe("true");
    expect(shortcut("Este mês").getAttribute("aria-pressed")).toBe("false");
  });

  it("um atalho escolhido é entregue à página", async () => {
    picker();
    await openOn("2026-09-01");

    press(shortcut("Este mês"));

    expect(onPreset).toHaveBeenCalledExactlyOnceWith("this-month");
  });

  it("um intervalo escolhido no calendário é entregue à página", async () => {
    picker();
    await openOn("2026-09-07");

    press(day("2026-09-07"));
    press(day("2026-09-11"));

    expect(onCustom).toHaveBeenCalledExactlyOnceWith({
      from: "2026-09-07",
      to: "2026-09-11",
    });
  });

  it("sem conexão só este mês e o anterior abrem, com o motivo escrito", async () => {
    picker({ offline: true });
    await openOn("2026-09-01");

    for (const name of ["Últimos 30 dias", "Este ano"]) {
      expect(shortcut(name).getAttribute("aria-disabled")).toBe("true");
      expect(reasonOf(name)).toBe(OFFLINE_REASON);
    }
    for (const name of ["Este mês", "Mês passado"]) {
      expect(shortcut(name).getAttribute("aria-disabled")).toBeNull();
    }
  });

  it("com conexão todos os atalhos abrem e não há aviso de conexão", async () => {
    picker();
    await openOn("2026-09-01");

    for (const name of [
      "Este mês",
      "Mês passado",
      "Últimos 30 dias",
      "Este ano",
    ]) {
      expect(shortcut(name).getAttribute("aria-disabled")).toBeNull();
    }
    expect(screen.queryByText(OFFLINE_REASON)).toBeNull();
  });
});

describe("Início, a linha do período sem conexão", () => {
  it("o aviso sobre o que está na tela aparece junto com a frase de sem conexão", () => {
    render(
      <HomePeriodNotes
        disabled={false}
        note="Mostrando a cópia de 22/10"
        offline
      />
    );
    expect(screen.getByText(OFFLINE_REASON)).toBeTruthy();
    expect(screen.getByText("Mostrando a cópia de 22/10")).toBeTruthy();
  });
});
