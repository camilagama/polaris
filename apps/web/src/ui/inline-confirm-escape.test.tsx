// @vitest-environment happy-dom
import { act, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlineConfirm } from "@/ui/inline-confirm";

const findOpener = () => document.getElementById("opener");
const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

interface HarnessProps {
  busy: boolean;
  onOutside: (event: KeyboardEvent) => void;
}

function Harness({ busy, onOutside }: HarnessProps) {
  const [asking, setAsking] = useState(false);
  const show = useCallback(() => setAsking(true), []);
  const hide = useCallback(() => setAsking(false), []);
  const noop = useCallback(() => undefined, []);
  useEffect(() => {
    document.addEventListener("keydown", onOutside);
    return () => document.removeEventListener("keydown", onOutside);
  }, [onOutside]);
  return (
    <div>
      {asking ? (
        <InlineConfirm
          action="remoção"
          busy={busy}
          confirmLabel="Remover cliente"
          keepLabel="Manter cliente"
          object="Ana Lima"
          onConfirm={noop}
          onKeep={hide}
          opener={findOpener}
        >
          Remover tira a ficha da lista. Não dá para desfazer.
        </InlineConfirm>
      ) : (
        <button id="opener" onClick={show} type="button">
          Remover…
        </button>
      )}
    </div>
  );
}

function findBox() {
  return document.querySelector<HTMLElement>('[role="group"]');
}

async function openBox(busy: boolean) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const onOutside = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(<Harness busy={busy} onOutside={onOutside} />);
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => {
    findOpener()?.click();
  });
  const box = findBox();
  if (!box) {
    throw new Error("the box did not open");
  }
  await vi.waitFor(() => expect(document.activeElement).toBe(box));
  return { box, onOutside };
}

function press(target: Element, key: string) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("InlineConfirm, Esc", () => {
  it("keeps, gives the focus back to the opener and stops before the surrounding dialog", async () => {
    const { box, onOutside } = await openBox(false);
    const event = press(box, "Escape");
    expect(findBox()).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(findOpener()));
    expect(event.defaultPrevented).toBe(true);
    expect(onOutside).not.toHaveBeenCalled();
  });

  it("does not keep while busy, and still stops before the surrounding dialog", async () => {
    const { box, onOutside } = await openBox(true);
    const event = press(box, "Escape");
    expect(findBox()).toBe(box);
    expect(document.activeElement).toBe(box);
    expect(event.defaultPrevented).toBe(true);
    expect(onOutside).not.toHaveBeenCalled();
  });

  it("lets any other key through", async () => {
    const { box, onOutside } = await openBox(false);
    const event = press(box, "a");
    expect(findBox()).toBe(box);
    expect(event.defaultPrevented).toBe(false);
    expect(onOutside).toHaveBeenCalledTimes(1);
  });
});
