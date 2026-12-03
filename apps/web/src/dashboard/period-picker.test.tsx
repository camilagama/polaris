// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DateRange, RangePreset } from "@/ui/date-values";
import { PeriodPicker } from "./period-picker";
import {
  type Period,
  type PeriodPreset,
  PRESET_SHORTCUTS,
} from "./result-period";

interface CapturedProps {
  action?: string;
  clearable?: boolean;
  disabled?: boolean;
  label: string;
  only?: { reason: string; shortcuts: readonly RangePreset[] };
  onValueChange: (value: DateRange | null, shortcut?: RangePreset) => void;
  pressed?: RangePreset | null;
  shortcuts: readonly RangePreset[];
  span: { days: number; reason: string };
  today: string;
  value: Period;
}

const captured = vi.hoisted(() => ({ props: null as unknown }));

vi.mock("@/ui/date-range-picker", () => ({
  DateRangePicker: (props: unknown) => {
    captured.props = props;
    return null;
  },
}));

const TODAY = "2026-10-24";
const PERIOD: Period = { from: "2026-10-01", to: TODAY };

const onCustom = vi.fn<(period: Period) => void>();
const onPreset = vi.fn<(preset: PeriodPreset) => void>();

function seen(): CapturedProps {
  return captured.props as CapturedProps;
}

function mount(
  overrides: Partial<Parameters<typeof PeriodPicker>[0]> = {}
): void {
  render(
    <PeriodPicker
      onCustom={onCustom}
      onPreset={onPreset}
      period={PERIOD}
      preset="this-month"
      today={TODAY}
      {...overrides}
    />
  );
}

function choose(range: DateRange | null, shortcut?: RangePreset): void {
  mount();
  seen().onValueChange(range, shortcut);
}

function neither(): void {
  expect(onPreset).not.toHaveBeenCalled();
  expect(onCustom).not.toHaveBeenCalled();
}

beforeEach(() => {
  captured.props = null;
});

afterEach(() => {
  cleanup();
  onCustom.mockReset();
  onPreset.mockReset();
  vi.restoreAllMocks();
});

describe("PeriodPicker: o que o seletor devolve", () => {
  it.each(Object.entries(PRESET_SHORTCUTS) as [PeriodPreset, RangePreset][])(
    "PP-1: o atalho %s chama onPreset uma vez com %s e não chama onCustom",
    (preset, shortcut) => {
      choose({ from: "2026-09-25", to: TODAY }, shortcut);
      expect(onPreset).toHaveBeenCalledTimes(1);
      expect(onPreset).toHaveBeenCalledWith(preset);
      expect(onCustom).not.toHaveBeenCalled();
    }
  );

  it("PP-1: um atalho que não é de preset (hoje) segue como intervalo e chama onCustom", () => {
    const range = { from: TODAY, to: TODAY };
    choose(range, "hoje");
    expect(onCustom).toHaveBeenCalledWith(range);
    expect(onPreset).not.toHaveBeenCalled();
  });

  it("PP-2: um intervalo válido sem atalho chama onCustom com o intervalo e não chama onPreset", () => {
    const range = { from: "2026-08-03", to: "2026-08-19" };
    choose(range);
    expect(onCustom).toHaveBeenCalledTimes(1);
    expect(onCustom).toHaveBeenCalledWith(range);
    expect(onPreset).not.toHaveBeenCalled();
  });

  it("PP-3: null não chama nada", () => {
    choose(null);
    neither();
  });

  it("PP-4: um intervalo de 367 dias não chama nada, e um de 366 dias passa", () => {
    choose({ from: "2025-10-23", to: "2026-10-24" });
    neither();
    seen().onValueChange({ from: "2025-10-24", to: "2026-10-24" });
    expect(onCustom).toHaveBeenCalledTimes(1);
  });

  it("PP-4: um intervalo com a data inicial depois da final não chama nada", () => {
    choose({ from: "2026-10-20", to: "2026-10-10" });
    neither();
  });
});

describe("PeriodPicker: o que o seletor recebe", () => {
  it("PP-5: sem preset marcado quando o período é Período", () => {
    mount({ preset: "custom" });
    expect(seen().pressed).toBeNull();
  });

  it.each(Object.entries(PRESET_SHORTCUTS) as [PeriodPreset, RangePreset][])(
    "PP-5: o preset %s marca o atalho %s",
    (preset, shortcut) => {
      mount({ preset });
      expect(seen().pressed).toBe(shortcut);
    }
  );

  it("PP-5: oferece os 4 atalhos, até 366 dias, sem Limpar, com o rótulo Período", () => {
    mount();
    const props = seen();
    expect([...props.shortcuts].sort()).toEqual(
      ["30-dias", "este-ano", "este-mes", "mes-passado"].sort()
    );
    expect(props.action).toBe("editar");
    expect(props.span.days).toBe(366);
    expect(props.span.reason).toBe("Escolha até 1 ano");
    expect(props.clearable).toBe(false);
    expect(props.label).toBe("Período");
    expect(props.value).toEqual(PERIOD);
    expect(props.today).toBe(TODAY);
  });

  it("PP-6: disabled e only chegam ao seletor", () => {
    const only = { reason: "Sem conexão.", shortcuts: ["este-mes"] as const };
    mount({ disabled: true, only });
    expect(seen().disabled).toBe(true);
    expect(seen().only).toBe(only);
  });

  it("PP-6: sem disabled e sem only, o seletor não recebe nenhum dos dois", () => {
    mount();
    expect(seen().disabled).toBeUndefined();
    expect(seen().only).toBeUndefined();
  });
});
