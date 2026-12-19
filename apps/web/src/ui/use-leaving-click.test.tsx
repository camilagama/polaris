// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLeavingClick } from "./use-leaving-click";

const steps = vi.hoisted(() => [] as Array<() => void>);

vi.mock("@/ui/dialog-history", () => ({
  dialogEntries: () => ({
    afterSteps: (run: () => void) => {
      steps.push(run);
    },
  }),
}));

const calls: string[] = [];
const leave = vi.fn(() => {
  calls.push("leave");
});
const go = vi.fn(() => {
  calls.push("go");
});

function Link({
  leaveFn,
  goFn,
}: {
  leaveFn: (() => void) | undefined;
  goFn: () => void;
}) {
  const onClick = useLeavingClick(leaveFn, goFn);
  return (
    <a href="/destino" onClick={onClick}>
      ir
    </a>
  );
}

let host: HTMLDivElement;
let root: Root;

const show = (leaveFn: (() => void) | undefined, goFn: () => void) => {
  act(() => {
    root.render(<Link goFn={goFn} leaveFn={leaveFn} />);
  });
};

const click = (init: MouseEventInit = {}): boolean => {
  const link = host.querySelector("a");
  if (!link) {
    throw new Error("o link não está na tela");
  }
  let notCancelled = true;
  act(() => {
    notCancelled = link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ...init })
    );
  });
  return notCancelled;
};

const runTimers = () => {
  act(() => {
    vi.runAllTimers();
  });
};

const finishSteps = () => {
  const pending = steps.splice(0, steps.length);
  act(() => {
    for (const run of pending) {
      run();
    }
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  steps.length = 0;
  calls.length = 0;
  leave.mockClear();
  go.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("useLeavingClick", () => {
  it("clique simples: cancela o clique, fecha e só navega depois dos timers e dos passos", () => {
    show(leave, go);
    expect(click()).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(steps).toHaveLength(0);
    runTimers();
    expect(steps).toHaveLength(1);
    expect(go).not.toHaveBeenCalled();
    finishSteps();
    expect(go).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["leave", "go"]);
  });

  it.each([
    ["meta", { metaKey: true }],
    ["ctrl", { ctrlKey: true }],
    ["shift", { shiftKey: true }],
    ["alt", { altKey: true }],
    ["botão do meio", { button: 1 }],
  ])(
    "%s: nem fecha nem navega e deixa o clique ao navegador",
    (_name, init) => {
      show(leave, go);
      const notCancelled = click(init);
      runTimers();
      finishSteps();
      expect(notCancelled).toBe(true);
      expect(leave).not.toHaveBeenCalled();
      expect(go).not.toHaveBeenCalled();
    }
  );

  it("segundo toque a caminho: cancela e navega uma vez só", () => {
    show(leave, go);
    click();
    expect(click()).toBe(false);
    runTimers();
    finishSteps();
    expect(leave).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("depois de navegar, um novo clique volta a valer", () => {
    show(leave, go);
    click();
    runTimers();
    finishSteps();
    click();
    runTimers();
    finishSteps();
    expect(go).toHaveBeenCalledTimes(2);
  });

  it("sem leave: navega igual", () => {
    show(undefined, go);
    click();
    runTimers();
    finishSteps();
    expect(leave).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("go trocado entre o render e o clique: chama o mais recente", () => {
    const first = vi.fn();
    const latest = vi.fn();
    show(leave, first);
    show(leave, latest);
    click();
    runTimers();
    finishSteps();
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
