// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button";

const mounted: (() => void)[] = [];
const noop = () => undefined;

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

async function press(host: HTMLElement) {
  await act(async () => {
    host.querySelector("button")?.click();
    await Promise.resolve();
  });
}

describe("CopyButton, texto que muda", () => {
  it("copia o texto que está na tela agora, não o de quando o botão apareceu", async () => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    mounted.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    act(() => {
      root.render(
        <CopyButton onResult={noop} text="https://loja.example/antigo" />
      );
    });
    act(() => {
      root.render(
        <CopyButton onResult={noop} text="https://loja.example/novo" />
      );
    });

    await press(host);

    expect(writeText.mock.calls).toEqual([["https://loja.example/novo"]]);
  });
});
