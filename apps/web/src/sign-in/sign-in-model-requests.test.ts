import { afterEach, describe, expect, it, vi } from "vitest";
import {
  googleAuthorizationUrl,
  hasSession,
  loadAuthMethods,
  startGoogleSignIn,
} from "./sign-in-model";

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Rede presa: a resposta só termina quando o prazo que o pedido levou vence. */
function stuckNetwork() {
  const deadline = new AbortController();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(deadline.signal);
  const fetcher = vi.fn<Fetcher>(
    (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("prazo", "TimeoutError"))
        );
      })
  );
  return { deadline, fetcher, timeout };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("prazos da entrada numa rede presa", () => {
  it.each([
    ["os métodos de entrada", 6000, loadAuthMethods, null],
    ["a sessão", 6000, hasSession, false],
    [
      "o começo do Google",
      15_000,
      (fetcher: Fetcher) => startGoogleSignIn(undefined, fetcher),
      { failure: "indisponivel", status: "failed" },
    ],
  ])(
    "desiste de esperar %s depois de %i ms",
    async (_name, ms, ask, gaveUp) => {
      const { deadline, fetcher, timeout } = stuckNetwork();

      const pending = ask(fetcher);

      expect(timeout).toHaveBeenCalledWith(ms);
      expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(deadline.signal);
      deadline.abort();
      await expect(pending).resolves.toEqual(gaveUp);
    }
  );
});

describe("cookies e tipo do pedido", () => {
  it("lê a sessão com o cookie: quem volta do Google não cai de novo na entrada", async () => {
    const serverWithCookie: Fetcher = async (_input, init) =>
      Response.json(
        init?.credentials === "omit" ? null : { session: { id: "s1" } }
      );

    await expect(hasSession(serverWithCookie)).resolves.toBe(true);
  });

  it("começa o Google em JSON e guardando o cookie de estado que a volta confere", async () => {
    const fetcher = vi.fn<Fetcher>(async () => Response.json({}));

    await startGoogleSignIn(undefined, fetcher);

    const init = fetcher.mock.calls[0]?.[1];
    expect(init?.credentials).toBe("same-origin");
    expect(init?.headers).toEqual({ "content-type": "application/json" });
  });
});

describe("endereço do Google", () => {
  it("recusa um host que só termina com o nome do de contas", () => {
    expect(
      googleAuthorizationUrl({ url: "https://evilaccounts.google.com/o" })
    ).toBeNull();
  });
});
