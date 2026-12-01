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

function redirectTo(url: string): GoogleStart {
  return { status: "redirect", url };
}

describe("useGoogleStart: o endereço de destino é conferido de novo antes de sair", () => {
  it.each([
    ["outro domínio", "https://evil.example/o/oauth2/v2/auth"],
    [
      "domínio que só começa com o do Google",
      "https://accounts.google.com.evil.example/",
    ],
    ["http em vez de https", "http://accounts.google.com/o/oauth2/v2/auth"],
  ])(
    "%s vira indisponível, devolve o botão e não navega",
    async (_name, url) => {
      startGoogleSignIn.mockResolvedValueOnce(redirectTo(url));
      const { result } = renderHook(() => useGoogleStart(undefined));

      act(() => {
        result.current.start();
      });
      await waitFor(() => expect(result.current.failure).toBe("indisponivel"));

      expect(assign).not.toHaveBeenCalled();
      expect(result.current.starting).toBe(false);
      expect(result.current.startedRef.current).toBe(false);
    }
  );

  it("o endereço de accounts.google.com navega, na forma que o navegador entende", async () => {
    startGoogleSignIn.mockResolvedValueOnce(
      redirectTo("HTTPS://ACCOUNTS.GOOGLE.COM:443/o/oauth2/v2/auth?x=1")
    );
    const { result } = renderHook(() => useGoogleStart(undefined));

    act(() => {
      result.current.start();
    });
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));

    expect(assign).toHaveBeenCalledWith(
      "https://accounts.google.com/o/oauth2/v2/auth?x=1"
    );
    expect(result.current.failure).toBeNull();
    expect(result.current.starting).toBe(true);
  });
});
