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

async function load() {
  vi.resetModules();
  vi.doMock("../sign-in/sign-in-model", () => ({ loadAuthMethods }));
  vi.doMock("../offline/runtime/enabled", () => ({
    OFFLINE_RUNTIME_ENABLED: false,
  }));
  const testing = await import("@testing-library/react");
  const tabs = await import("./settings-tabs");
  return { ...testing, ...tabs };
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

async function loaded() {
  const subject = await load();
  cleanupLoaded = subject.cleanup;
  return subject;
}

describe("usePasswordOn, memória da página e troca de enabled", () => {
  it("a página lembra também que a senha está desligada: o segundo uso começa em false, não em true", async () => {
    const { renderHook, waitFor, usePasswordOn } = await loaded();

    loadAuthMethods.mockResolvedValueOnce(methods(false));
    const first = renderHook(() => usePasswordOn());
    await waitFor(() => expect(first.result.current).toBe(false));
    first.unmount();

    loadAuthMethods.mockReturnValueOnce(new Promise(() => undefined));
    const second = renderHook(() => usePasswordOn());
    expect(second.result.current).toBe(false);
  });

  it("ligar o enabled depois de montado pergunta ao servidor e vira o que ele disse", async () => {
    const { renderHook, waitFor, usePasswordOn } = await loaded();

    const hook = renderHook(({ enabled }) => usePasswordOn(enabled), {
      initialProps: { enabled: false },
    });
    expect(hook.result.current).toBeNull();
    expect(loadAuthMethods).not.toHaveBeenCalled();

    loadAuthMethods.mockResolvedValueOnce(methods(true));
    hook.rerender({ enabled: true });
    await waitFor(() => expect(hook.result.current).toBe(true));
    expect(loadAuthMethods).toHaveBeenCalledTimes(1);
  });

  it("a resposta de uma leitura largada ao desligar o enabled não vira o estado quando ele liga de novo", async () => {
    const { act, renderHook, usePasswordOn } = await loaded();

    let answerFirst: (value: AuthMethods) => void = () => undefined;
    loadAuthMethods.mockReturnValueOnce(
      new Promise<AuthMethods>((resolve) => {
        answerFirst = resolve;
      })
    );
    const hook = renderHook(({ enabled }) => usePasswordOn(enabled), {
      initialProps: { enabled: true },
    });
    expect(loadAuthMethods).toHaveBeenCalledTimes(1);

    hook.rerender({ enabled: false });
    loadAuthMethods.mockReturnValueOnce(new Promise(() => undefined));
    hook.rerender({ enabled: true });
    expect(loadAuthMethods).toHaveBeenCalledTimes(2);

    await act(async () => {
      answerFirst(methods(true));
      await loadAuthMethods.mock.results[0]?.value;
      await Promise.resolve();
    });
    expect(hook.result.current).toBeNull();
  });
});
