// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EntryMethods, useEntryMethods } from "./entry-methods";
import type { AuthMethodsView } from "./sign-in-model";

const ON: AuthMethodsView = {
  emailPassword: true,
  google: true,
  turnstileSiteKey: "k",
};
const OFF: AuthMethodsView = {
  emailPassword: false,
  google: true,
  turnstileSiteKey: null,
};

const replace = vi.fn();

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// `load` is a dependency of the effect: a new function per render would restart the read forever.
function render(
  load: () => Promise<AuthMethodsView | null>,
  redirectWhenOff?: boolean
) {
  return renderHook(() => useEntryMethods(load, redirectWhenOff));
}

const stateOf = (methods: EntryMethods) => methods.state;

beforeEach(() => {
  replace.mockReset();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    replace,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useEntryMethods: pronto", () => {
  it("starts loading and ends ready with google and the site key", async () => {
    const load = vi.fn().mockResolvedValue(ON);
    const { result } = render(load);

    expect(result.current.methods).toEqual({ state: "loading" });
    await waitFor(() =>
      expect(result.current.methods).toEqual({
        google: true,
        siteKey: "k",
        state: "ready",
      })
    );
    expect(load).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("useEntryMethods: sem resposta", () => {
  it("ends unavailable when the answer is null", async () => {
    const load = vi.fn().mockResolvedValue(null);
    const { result } = render(load);

    await waitFor(() =>
      expect(result.current.methods).toEqual({ state: "unavailable" })
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("ends unavailable when the read rejects", async () => {
    const load = vi.fn().mockRejectedValue(new Error("rede"));
    const { result } = render(load);

    await waitFor(() =>
      expect(result.current.methods).toEqual({ state: "unavailable" })
    );
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("useEntryMethods: senha desligada", () => {
  it("sends the person to /entrar and shows neither off nor ready", async () => {
    const load = vi.fn().mockResolvedValue(OFF);
    const { result } = render(load);

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace).toHaveBeenCalledWith("/entrar");
    await act(async () => undefined);
    expect(stateOf(result.current.methods)).toBe("loading");
  });

  it("is off, without going anywhere, when redirectWhenOff is false", async () => {
    const load = vi.fn().mockResolvedValue(OFF);
    const { result } = render(load, false);

    await waitFor(() =>
      expect(result.current.methods).toEqual({ state: "off" })
    );
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("useEntryMethods: tentar novamente", () => {
  it("reads again through loading and ends ready with the second answer", async () => {
    const second = deferred<AuthMethodsView | null>();
    const load = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockReturnValueOnce(second.promise);
    const { result } = render(load);

    await waitFor(() =>
      expect(result.current.methods).toEqual({ state: "unavailable" })
    );
    expect(load).toHaveBeenCalledTimes(1);

    act(() => result.current.retry());

    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(result.current.methods).toEqual({ state: "loading" });

    await act(async () => {
      second.resolve({ ...ON, google: false, turnstileSiteKey: "k2" });
      await second.promise;
    });
    await waitFor(() =>
      expect(result.current.methods).toEqual({
        google: false,
        siteKey: "k2",
        state: "ready",
      })
    );
  });
});

describe("useEntryMethods: resposta velha", () => {
  it("ignores an answer that arrives after the page left", async () => {
    const late = deferred<AuthMethodsView | null>();
    const load = vi.fn().mockReturnValue(late.promise);
    const { unmount } = render(load);

    expect(load).toHaveBeenCalledTimes(1);
    unmount();
    await act(async () => {
      late.resolve(OFF);
      await late.promise;
    });

    expect(replace).not.toHaveBeenCalled();
  });

  it("ignores the first answer when a retry already started the second read", async () => {
    const first = deferred<AuthMethodsView | null>();
    const second = deferred<AuthMethodsView | null>();
    const load = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result } = render(load);

    act(() => result.current.retry());
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    await act(async () => {
      first.resolve(ON);
      await first.promise;
    });
    expect(result.current.methods).toEqual({ state: "loading" });
  });

  it("ignores a first read that rejects after a retry already started the second", async () => {
    const second = deferred<AuthMethodsView | null>();
    let failFirst: (reason: unknown) => void = () => undefined;
    const first = new Promise<AuthMethodsView | null>((_, fail) => {
      failFirst = fail;
    });
    const load = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second.promise);
    const { result } = render(load);

    act(() => result.current.retry());
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    await act(async () => {
      failFirst(new Error("rede"));
      await first.catch(() => undefined);
    });
    expect(result.current.methods).toEqual({ state: "loading" });
  });
});
