import { afterEach, describe, expect, it, vi } from "vitest";
import { postAuth } from "./password-model";

const ok = async (_path: string, _init?: RequestInit) => Response.json({});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("postAuth", () => {
  it("leva o cookie da sessão, sem o qual a troca de senha volta como sessão encerrada", async () => {
    const fetcher = vi.fn(ok);

    await postAuth("/api/auth/change-password", {}, { fetcher });

    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe("same-origin");
  });

  it("espera 20 s pela resposta e, vencido o prazo, conta como sem resposta", async () => {
    const deadline = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(deadline.signal);
    const fetcher = vi.fn(
      (_path: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("prazo", "TimeoutError"))
          );
        })
    );

    const pending = postAuth("/api/auth/sign-in/email", {}, { fetcher });

    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(deadline.signal);
    deadline.abort();
    await expect(pending).resolves.toEqual({
      body: null,
      code: null,
      status: 0,
    });
  });
});
