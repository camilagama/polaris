// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthMethodsView } from "../sign-in/sign-in-model";

type AuthMethods = AuthMethodsView | null;

const loadAuthMethods = vi.fn<() => Promise<AuthMethods>>();

const methods = (emailPassword: boolean): AuthMethods => ({
  emailPassword,
  google: false,
  turnstileSiteKey: null,
});

/**
 * The module keeps what the server said for the life of the page, so each case
 * loads it fresh. React and the testing library load fresh with it, or the
 * hooks would run against two copies of React.
 */
async function load(offlineRuntime: boolean) {
  vi.resetModules();
  vi.doMock("../sign-in/sign-in-model", () => ({ loadAuthMethods }));
  vi.doMock("../offline/runtime/enabled", () => ({
    OFFLINE_RUNTIME_ENABLED: offlineRuntime,
  }));
  const testing = await import("@testing-library/react");
  const tabs = await import("./settings-tabs");
  const settled = () =>
    testing.act(async () => {
      await Promise.allSettled(
        loadAuthMethods.mock.results.map((call) => call.value)
      );
      await Promise.resolve();
    });
  return { ...testing, ...tabs, settled };
}

let cleanupLoaded: (() => void) | undefined;

beforeEach(() => {
  loadAuthMethods.mockReset();
  cleanupLoaded = undefined;
});

afterEach(() => {
  cleanupLoaded?.();
  vi.doUnmock("../sign-in/sign-in-model");
  vi.doUnmock("../offline/runtime/enabled");
});

async function loaded(offlineRuntime: boolean) {
  const subject = await load(offlineRuntime);
  cleanupLoaded = subject.cleanup;
  return subject;
}

describe("usePasswordOn", () => {
  it("começa sem saber e vira o que o servidor disse da senha", async () => {
    const { renderHook, waitFor, usePasswordOn } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const on = renderHook(() => usePasswordOn());
    expect(on.result.current).toBeNull();
    await waitFor(() => expect(on.result.current).toBe(true));
    on.unmount();

    loadAuthMethods.mockResolvedValueOnce(methods(false));
    const off = renderHook(() => usePasswordOn());
    await waitFor(() => expect(off.result.current).toBe(false));
  });

  it("desligado não pergunta ao servidor, nem depois de a página já ter aprendido a senha", async () => {
    const { renderHook, waitFor, usePasswordOn, settled } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const learned = renderHook(() => usePasswordOn());
    await waitFor(() => expect(learned.result.current).toBe(true));
    learned.unmount();
    loadAuthMethods.mockClear();

    const disabled = renderHook(() => usePasswordOn(false));
    expect(disabled.result.current).toBeNull();
    await settled();
    expect(disabled.result.current).toBeNull();
    expect(loadAuthMethods).not.toHaveBeenCalled();
  });

  it("a página lembra o que o servidor disse: o segundo uso já começa sabendo da senha", async () => {
    const { renderHook, waitFor, usePasswordOn } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const first = renderHook(() => usePasswordOn());
    await waitFor(() => expect(first.result.current).toBe(true));
    first.unmount();

    loadAuthMethods.mockReturnValueOnce(new Promise(() => undefined));
    const second = renderHook(() => usePasswordOn());
    expect(second.result.current).toBe(true);
  });

  it("uma leitura que falha, sem nada sabido, deixa a senha desligada", async () => {
    const { renderHook, waitFor, usePasswordOn } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(null);
    const hook = renderHook(() => usePasswordOn());
    expect(hook.result.current).toBeNull();
    await waitFor(() => expect(hook.result.current).toBe(false));
  });

  it("uma leitura que falha não apaga o que a página já sabia da senha", async () => {
    const { renderHook, waitFor, usePasswordOn, settled } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const first = renderHook(() => usePasswordOn());
    await waitFor(() => expect(first.result.current).toBe(true));
    first.unmount();

    loadAuthMethods.mockResolvedValueOnce(null);
    const failed = renderHook(() => usePasswordOn());
    await waitFor(() => expect(loadAuthMethods).toHaveBeenCalledTimes(2));
    await settled();
    expect(failed.result.current).toBe(true);
    failed.unmount();

    loadAuthMethods.mockReturnValueOnce(new Promise(() => undefined));
    const next = renderHook(() => usePasswordOn());
    expect(next.result.current).toBe(true);
  });

  it("uma leitura que rejeita não estoura e deixa o valor como estava", async () => {
    const { renderHook, waitFor, usePasswordOn, settled } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const first = renderHook(() => usePasswordOn());
    await waitFor(() => expect(first.result.current).toBe(true));
    first.unmount();

    loadAuthMethods.mockRejectedValueOnce(new Error("rede"));
    const rejected = renderHook(() => usePasswordOn());
    await waitFor(() => expect(loadAuthMethods).toHaveBeenCalledTimes(2));
    await settled();
    expect(rejected.result.current).toBe(true);
  });
});

describe("useHasAccountScreen", () => {
  it("com o runtime offline construído sempre oferece Minha conta e não pergunta ao servidor", async () => {
    const { renderHook, useHasAccountScreen, settled } = await loaded(true);

    const hook = renderHook(() => useHasAccountScreen());
    expect(hook.result.current).toBe(true);
    await settled();
    expect(hook.result.current).toBe(true);
    expect(loadAuthMethods).not.toHaveBeenCalled();
  });

  it("sem o runtime offline começa sem Minha conta e a oferece quando a senha está ligada", async () => {
    const { renderHook, waitFor, useHasAccountScreen } = await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    const hook = renderHook(() => useHasAccountScreen());
    expect(hook.result.current).toBe(false);
    await waitFor(() => expect(hook.result.current).toBe(true));
  });

  it("sem o runtime offline não oferece Minha conta com a senha desligada", async () => {
    const { renderHook, waitFor, useHasAccountScreen, settled } =
      await loaded(false);

    loadAuthMethods.mockResolvedValueOnce(methods(false));
    const hook = renderHook(() => useHasAccountScreen());
    expect(hook.result.current).toBe(false);
    await waitFor(() => expect(loadAuthMethods).toHaveBeenCalledTimes(1));
    await settled();
    expect(hook.result.current).toBe(false);
  });
});
