// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStepClicks } from "./use-step-clicks";

const pressed = vi.fn();

/** The device's clock: what `performance.now` answers, in the same scale as the events' `timeStamp`. */
let clock = 0;

function Step() {
  const { changingStep, onPurpose } = useStepClicks();
  return (
    <>
      <button {...changingStep(() => undefined)} type="button">
        Trocar
      </button>
      <button {...onPurpose(pressed)} type="button">
        Confirmar
      </button>
    </>
  );
}

let host: HTMLDivElement;
let root: Root;

const show = () => {
  act(() => {
    root.render(<Step />);
  });
};

/** A finger on the button: the pointer goes down and the click carries the time the tap was made. */
const tap = (label: string, madeAt: number) => {
  const button = [...host.querySelectorAll("button")].find(
    (found) => found.textContent === label
  );
  if (!button) {
    throw new Error(`o botão ${label} não está na tela`);
  }
  const click = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    detail: 1,
  });
  Object.defineProperty(click, "timeStamp", { value: madeAt });
  act(() => {
    button.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })
    );
    button.dispatchEvent(click);
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  pressed.mockClear();
  clock = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.restoreAllMocks();
});

describe("useStepClicks", () => {
  it("sem `newStep`, aparecer não é trocar de passo: o toque logo depois de a tela aparecer age", () => {
    show();

    tap("Confirmar", 10_100);

    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it("julga o toque pela hora em que foi feito, mesmo que o aparelho ocupado só o atenda bem depois", () => {
    show();
    tap("Trocar", 10_000);
    clock = 15_000;

    tap("Confirmar", 10_200);

    expect(pressed).not.toHaveBeenCalled();
    tap("Confirmar", 11_000);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
