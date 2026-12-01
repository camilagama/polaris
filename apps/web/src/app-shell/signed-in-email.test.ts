// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSignedInEmail, useSignedInUser } from "./signed-in-email";

const { read, setUserSpy } = vi.hoisted(() => ({
  read: vi.fn(),
  setUserSpy: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const [value, set] = actual.useState(initial);
      const spied = actual.useCallback(
        (next: unknown) => {
          setUserSpy(next);
          set(next);
        },
        [set]
      );
      return [value, spied];
    },
  };
});

vi.mock("../lib/browser-connection", () => ({
  browserSessionLookup: { read },
}));

const NONE = { email: null, name: null };
const ANA = { email: "ana@loja.com", name: "Ana" };

const answer = (status: number, body: unknown) => ({ body, status });

const sessionOf = (user: unknown) => ({ user });

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  read.mockReset();
  setUserSpy.mockReset();
});

afterEach(cleanup);

describe("useSignedInUser: só uma resposta 2xx vale", () => {
  it("começa em nulos e termina com o e-mail e o nome da sessão 200", async () => {
    read.mockResolvedValue(answer(200, sessionOf(ANA)));

    const { result } = renderHook(() => useSignedInUser());

    expect(result.current).toEqual(NONE);
    await waitFor(() => expect(result.current).toEqual(ANA));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("useSignedInEmail devolve só o e-mail da sessão 200", async () => {
    read.mockResolvedValue(answer(200, sessionOf(ANA)));

    const { result } = renderHook(() => useSignedInEmail());

    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe("ana@loja.com"));
  });

  it("o status 299 vale com o usuário no corpo", async () => {
    read.mockResolvedValue(answer(299, sessionOf(ANA)));

    const { result } = renderHook(() => useSignedInUser());

    await waitFor(() => expect(result.current).toEqual(ANA));
  });

  it.each([199, 300, 401])(
    "o status %i com o mesmo corpo deixa e-mail e nome nulos",
    async (status) => {
      read.mockResolvedValue(answer(status, sessionOf(ANA)));

      const { result } = renderHook(() => useSignedInUser());

      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      await settle();
      expect(result.current).toEqual(NONE);
    }
  );

  it("nome vazio vira nulo e o e-mail fica", async () => {
    read.mockResolvedValue(
      answer(200, sessionOf({ email: "ana@loja.com", name: "" }))
    );

    const { result } = renderHook(() => useSignedInUser());

    await waitFor(() =>
      expect(result.current).toEqual({ email: "ana@loja.com", name: null })
    );
  });

  it("nome que não é texto vira nulo e o e-mail fica", async () => {
    read.mockResolvedValue(
      answer(200, sessionOf({ email: "ana@loja.com", name: 42 }))
    );

    const { result } = renderHook(() => useSignedInUser());

    await waitFor(() =>
      expect(result.current).toEqual({ email: "ana@loja.com", name: null })
    );
  });

  it("e-mail vazio vira nulo e o nome fica", async () => {
    read.mockResolvedValue(answer(200, sessionOf({ email: "", name: "Ana" })));

    const { result } = renderHook(() => useSignedInUser());

    await waitFor(() =>
      expect(result.current).toEqual({ email: null, name: "Ana" })
    );
  });

  it.each([
    ["corpo nulo", null],
    ["corpo sem user", {}],
  ])(
    "%s com status 200 grava nulos sem erro no console",
    async (_label, body) => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      read.mockResolvedValue(answer(200, body));

      const { result } = renderHook(() => useSignedInUser());

      await waitFor(() => expect(setUserSpy).toHaveBeenCalledTimes(1));
      await settle();
      expect(setUserSpy).toHaveBeenCalledWith(NONE);
      expect(result.current).toEqual(NONE);
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    }
  );

  it("a resposta que chega depois da desmontagem não grava nada", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    let resolveRead: (value: ReturnType<typeof answer>) => void = () =>
      undefined;
    read.mockReturnValue(
      new Promise((resolve) => {
        resolveRead = resolve;
      })
    );

    const { result, unmount } = renderHook(() => useSignedInUser());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => {
      resolveRead(answer(200, sessionOf(ANA)));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(setUserSpy).not.toHaveBeenCalled();
    expect(result.current).toEqual(NONE);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("a leitura que rejeita deixa e-mail e nome nulos", async () => {
    read.mockRejectedValue(new Error("sem rede"));

    const { result } = renderHook(() => useSignedInUser());

    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    await settle();
    expect(result.current).toEqual(NONE);
  });
});
