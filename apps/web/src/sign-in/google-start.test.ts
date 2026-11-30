// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoogleStart } from "./google-start";
import type { GoogleStart } from "./sign-in-model";

const startGoogleSignIn = vi.fn();

vi.mock("./sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./sign-in-model")>()),
  startGoogleSignIn: (returnTo: string | undefined) =>
    startGoogleSignIn(returnTo),
}));

const GOOGLE_URL = "https://accounts.google.com/o/oauth2/v2/auth?x=1";

const redirect: GoogleStart = { status: "redirect", url: GOOGLE_URL };
const failed: GoogleStart = { failure: "limite", status: "failed" };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function pageshow(persisted: boolean) {
  const event = new Event("pageshow");
  Object.defineProperty(event, "persisted", { value: persisted });
  act(() => {
    window.dispatchEvent(event);
  });
}

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  startGoogleSignIn.mockReset();
  assign = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    assign,
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function startAndSettle(
  result: { current: ReturnType<typeof useGoogleStart> },
  answer: GoogleStart
) {
  startGoogleSignIn.mockResolvedValueOnce(answer);
  act(() => {
    result.current.start();
  });
  await waitFor(() => {
    expect(result.current.starting).toBe(answer.status === "redirect");
  });
  if (answer.status === "redirect") {
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  }
}

describe("useGoogleStart", () => {
  it("um segundo clique não chama o início de novo", async () => {
    const pending = deferred<GoogleStart>();
    startGoogleSignIn.mockReturnValue(pending.promise);
    const { result } = renderHook(() => useGoogleStart("/inicio"));

    act(() => {
      result.current.start();
      result.current.start();
    });

    expect(startGoogleSignIn).toHaveBeenCalledTimes(1);
    expect(startGoogleSignIn).toHaveBeenCalledWith("/inicio");
    expect(result.current.starting).toBe(true);

    pending.resolve(redirect);
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  });

  it("o redirecionamento leva a página ao Google e o botão segue pendente", async () => {
    const { result } = renderHook(() => useGoogleStart(undefined));

    await startAndSettle(result, redirect);

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(GOOGLE_URL);
    expect(result.current.starting).toBe(true);
    expect(result.current.startedRef.current).toBe(true);
    expect(result.current.failure).toBeNull();
  });

  it("a falha devolve o botão e um novo clique tenta de novo zerando a falha", async () => {
    const { result } = renderHook(() => useGoogleStart(undefined));

    await startAndSettle(result, failed);

    expect(result.current.starting).toBe(false);
    expect(result.current.failure).toBe("limite");
    expect(result.current.startedRef.current).toBe(false);
    expect(assign).not.toHaveBeenCalled();

    const retry = deferred<GoogleStart>();
    startGoogleSignIn.mockReturnValueOnce(retry.promise);
    act(() => {
      result.current.start();
    });

    expect(startGoogleSignIn).toHaveBeenCalledTimes(2);
    expect(result.current.failure).toBeNull();
    expect(result.current.starting).toBe(true);

    retry.resolve(failed);
    await waitFor(() => expect(result.current.starting).toBe(false));
  });

  it("a exceção do início vira indisponível e devolve o botão", async () => {
    startGoogleSignIn.mockRejectedValueOnce(new Error("rede"));
    const { result } = renderHook(() => useGoogleStart(undefined));

    act(() => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.failure).toBe("indisponivel"));

    expect(result.current.starting).toBe(false);
    expect(result.current.startedRef.current).toBe(false);
  });

  it("a página que volta do cache deixa o botão pronto, e um pageshow comum não mexe", async () => {
    const { result } = renderHook(() => useGoogleStart(undefined));
    await startAndSettle(result, redirect);
    expect(result.current.starting).toBe(true);

    pageshow(false);

    expect(result.current.starting).toBe(true);
    expect(result.current.startedRef.current).toBe(true);

    pageshow(true);

    expect(result.current.starting).toBe(false);
    expect(result.current.startedRef.current).toBe(false);
  });

  it("desmontar tira o mesmo ouvinte de pageshow que foi posto", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useGoogleStart(undefined));
    const added = add.mock.calls.find(([type]) => type === "pageshow");

    unmount();

    expect(added).toBeDefined();
    expect(remove).toHaveBeenCalledWith("pageshow", added?.[1]);
  });
});
