// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLazyDialog } from "./use-lazy-dialog";

const Dialog = (_props: { onClose: () => void }) => null;
type Lazy = ReturnType<typeof useLazyDialog<{ onClose: () => void }>>;

const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) {
    unmount();
  }
});

function mountHook(
  load: () => Promise<typeof Dialog>,
  onLoadFailed: () => void
): { current: Lazy } {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const latest = {} as { current: Lazy };
  function Probe() {
    latest.current = useLazyDialog(load, onLoadFailed);
    return null;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<Probe />));
  unmounts.push(() => act(() => root.unmount()));
  return latest;
}

describe("useLazyDialog", () => {
  it("baixa uma vez só: o segundo pedido durante o carregamento não chama o import de novo", async () => {
    let arrive: (component: typeof Dialog) => void = () => undefined;
    const load = vi.fn(
      () =>
        new Promise<typeof Dialog>((resolve) => {
          arrive = resolve;
        })
    );
    const lazy = mountHook(load, vi.fn());
    expect(lazy.current.loading).toBe(false);

    act(() => lazy.current.openImport());
    act(() => lazy.current.openImport());
    expect(load).toHaveBeenCalledTimes(1);
    expect(lazy.current.open).toBe(true);
    expect(lazy.current.loading).toBe(true);
    expect(lazy.current.Dialog).toBeNull();

    await act(async () => arrive(Dialog));
    expect(lazy.current.Dialog).toBe(Dialog);
    expect(lazy.current.loading).toBe(false);
    expect(lazy.current.open).toBe(true);

    act(() => lazy.current.closeImport());
    act(() => lazy.current.openImport());
    expect(load).toHaveBeenCalledTimes(1);
    expect(lazy.current.open).toBe(true);
    expect(lazy.current.loading).toBe(false);
  });

  it("falha ao baixar: fecha, avisa, sai do carregando e o próximo pedido tenta de novo", async () => {
    const onLoadFailed = vi.fn();
    const load = vi
      .fn<() => Promise<typeof Dialog>>()
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValueOnce(Dialog);
    const lazy = mountHook(load, onLoadFailed);

    await act(async () => lazy.current.openImport());
    expect(onLoadFailed).toHaveBeenCalledTimes(1);
    expect(lazy.current.open).toBe(false);
    expect(lazy.current.loading).toBe(false);
    expect(lazy.current.Dialog).toBeNull();

    await act(async () => lazy.current.openImport());
    expect(lazy.current.Dialog).toBe(Dialog);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
