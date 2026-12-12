// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button";

const writeText = vi.fn();
const mounted: (() => void)[] = [];

function setClipboard(value: unknown) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value,
  });
}

function mount(element: ReactElement) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  let unmounted = false;
  const unmount = () => {
    if (unmounted) {
      return;
    }
    unmounted = true;
    act(() => root.unmount());
    host.remove();
  };
  mounted.push(unmount);
  return { host, unmount };
}

const button = (host: HTMLElement) => {
  const found = host.querySelector("button");
  if (!found) {
    throw new Error("the button was not drawn");
  }
  return found;
};

async function press(host: HTMLElement) {
  await act(async () => {
    button(host).click();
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
    for (const unmount of mounted.splice(0)) {
      unmount();
    }
    vi.useRealTimers();
  });

  it("um segundo toque recomeça os 2 s do Copiado", async () => {
    const onRest = vi.fn();
    const { host } = mount(
      <CopyButton onRest={onRest} onResult={vi.fn()} text="x" />
    );
    await press(host);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    await press(host);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(button(host).textContent).toBe("Copiado");
    expect(onRest).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(button(host).textContent).toBe("Copiar");
    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("falha depois de um sucesso: volta a Copiar e o temporizador do sucesso não chama onRest", async () => {
    const onRest = vi.fn();
    const onResult = vi.fn();
    const { host } = mount(
      <CopyButton onRest={onRest} onResult={onResult} text="x" />
    );
    await press(host);
    expect(button(host).textContent).toBe("Copiado");
    writeText.mockRejectedValueOnce(new Error("recusado"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    await press(host);
    expect(onResult).toHaveBeenLastCalledWith("failed");
    expect(button(host).textContent).toBe("Copiar");
    expect(button(host).getAttribute("aria-label")).not.toBe("Copiado");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(onRest).not.toHaveBeenCalled();
  });

  it("desmontado antes dos 2 s, não chama onRest", async () => {
    const onRest = vi.fn();
    const { host, unmount } = mount(
      <CopyButton onRest={onRest} onResult={vi.fn()} text="x" />
    );
    await press(host);
    unmount();
    await vi.advanceTimersByTimeAsync(3000);
    expect(onRest).not.toHaveBeenCalled();
  });

  it("diz o nome pedido enquanto parado, copia o texto e avisa o resultado", async () => {
    const onResult = vi.fn();
    const { host } = mount(
      <CopyButton name="Copiar a@b.c" onResult={onResult} text="a@b.c" />
    );
    expect(button(host).getAttribute("aria-label")).toBe("Copiar a@b.c");
    await press(host);
    expect(writeText).toHaveBeenCalledWith("a@b.c");
    expect(onResult).toHaveBeenCalledWith("copied");
    expect(button(host).getAttribute("aria-label")).toBe("Copiado");
  });
});
