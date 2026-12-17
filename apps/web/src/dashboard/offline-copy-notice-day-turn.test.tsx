// @vitest-environment happy-dom
import { act, Profiler } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORE_TODAY_TICK_MS } from "../lib/use-store-today";
import { OfflineCopyNotice } from "./offline-copy-notice";

const ZONE = "America/Sao_Paulo";
const SUPPORT = "Vendas feitas depois não estão aqui.";
const COPY_OF_TODAY = "2026-10-23T15:00:00.000Z";
const BEFORE_STORE_MIDNIGHT = "2026-10-24T02:58:30.000Z";
const mounted: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(BEFORE_STORE_MIDNIGHT) });
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.useRealTimers();
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const commits = vi.fn();
  act(() => {
    root.render(
      <Profiler id="notice" onRender={commits}>
        <OfflineCopyNotice
          generatedAt={COPY_OF_TODAY}
          online={{ onRetry: () => undefined }}
          timezone={ZONE}
          waitingChanges={0}
        />
      </Profiler>
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const shown = () =>
    [...host.querySelectorAll("p")]
      .map((p) => p.textContent ?? "")
      .find((text) => text.startsWith("Mostrando os números")) ?? "";
  const retry = () => {
    const found = host.querySelector("button");
    if (!found) {
      throw new Error("Tentar novamente não foi desenhado");
    }
    return found;
  };
  return { commits, retry, shown };
}

function passMinutes(minutes: number) {
  for (let minute = 0; minute < minutes; minute += 1) {
    act(() => {
      vi.advanceTimersByTime(STORE_TODAY_TICK_MS);
    });
  }
}

describe("the notice of the copy with a connection, across the turn of the store's day", () => {
  it("says the date and the hour of the copy within a minute after the store's midnight", () => {
    const { shown } = mount();
    expect(shown()).toBe(`Mostrando os números de 12:00. ${SUPPORT}`);

    passMinutes(2);

    expect(shown()).toBe(`Mostrando os números de 23/10 às 12:00. ${SUPPORT}`);
  });

  it("follows the store's midnight, not the device's: UTC midnight, 21:00 in the store, changes nothing", () => {
    const { shown } = mount();

    vi.setSystemTime(new Date("2026-10-24T00:00:30.000Z"));
    passMinutes(1);
    expect(shown()).toBe(`Mostrando os números de 12:00. ${SUPPORT}`);

    vi.setSystemTime(new Date("2026-10-24T02:59:30.000Z"));
    passMinutes(1);
    expect(shown()).toBe(`Mostrando os números de 23/10 às 12:00. ${SUPPORT}`);
  });

  it("does not draw or change the notice for the minutes that pass before the turn", () => {
    const { commits, shown } = mount();
    const drawn = commits.mock.calls.length;
    const before = shown();

    vi.setSystemTime(new Date("2026-10-24T02:58:50.000Z"));
    passMinutes(1);

    expect(shown()).toBe(before);
    expect(commits).toHaveBeenCalledTimes(drawn);
  });

  it("keeps the focus on Tentar novamente when the day turns under it", () => {
    const { retry, shown } = mount();
    const button = retry();
    act(() => button.focus());
    expect(document.activeElement).toBe(button);

    passMinutes(2);

    expect(shown()).toContain("23/10 às 12:00");
    expect(retry()).toBe(button);
    expect(document.activeElement).toBe(button);
  });
});
