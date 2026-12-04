// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PixWaiting } from "./subscription-waiting";

const noop = () => undefined;

function renderWaiting() {
  return render(
    <PixWaiting
      handoff={{ emv: "00020126pix", url: null }}
      onChooseAgain={noop}
      onReread={noop}
      waitedOut={false}
    />
  );
}

describe("Copiar do código Pix", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("turns the button into Copiado for 2 s, and the status line stays", async () => {
    renderWaiting();
    await act(async () => {
      screen.getByRole("button", { name: "Copiar" }).click();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    expect(screen.getByText("Código copiado.")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(screen.getByText("Código copiado.")).toBeTruthy();
  });
});
