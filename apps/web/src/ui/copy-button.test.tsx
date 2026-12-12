// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button";

const writeText = vi.fn();

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value,
  });
}

async function press(name: string) {
  await act(async () => {
    screen.getByRole("button", { name }).click();
    await Promise.resolve();
  });
}

describe("CopyButton", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    writeText.mockReset().mockResolvedValue(undefined);
    setClipboard({ writeText });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("um segundo toque recomeça os 2 s do Copiado", async () => {
    const onRest = vi.fn();
    render(<CopyButton onRest={onRest} onResult={vi.fn()} text="x" />);
    await press("Copiar");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    await press("Copiado");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();
    expect(onRest).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("desmontado antes dos 2 s, não chama onRest", async () => {
    const onRest = vi.fn();
    const { unmount } = render(
      <CopyButton onRest={onRest} onResult={vi.fn()} text="x" />
    );
    await press("Copiar");
    unmount();
    await vi.advanceTimersByTimeAsync(3000);
    expect(onRest).not.toHaveBeenCalled();
  });

  it("diz o nome pedido enquanto parado e avisa o resultado", async () => {
    const onResult = vi.fn();
    render(<CopyButton name="Copiar a@b.c" onResult={onResult} text="a@b.c" />);
    await press("Copiar a@b.c");
    expect(writeText).toHaveBeenCalledWith("a@b.c");
    expect(onResult).toHaveBeenCalledWith("copied");
  });
});
