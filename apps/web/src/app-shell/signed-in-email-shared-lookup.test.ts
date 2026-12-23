// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSignedInEmail } from "./signed-in-email";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("../lib/browser-connection", async () => {
  const { createSessionLookup } = await import("../lib/session-lookup");
  return {
    browserSessionLookup: createSessionLookup({
      fetch: request,
      now: () => 0,
    }),
  };
});

afterEach(() => {
  cleanup();
});

describe("useSignedInEmail: a sessão é a da aba", () => {
  it("quem aparece depois reaproveita a resposta, sem perguntar outra vez ao servidor", async () => {
    request.mockImplementation(async () =>
      Response.json({ user: { email: "ana@loja.com", name: "Ana" } })
    );

    const first = renderHook(() => useSignedInEmail());
    await waitFor(() => expect(first.result.current).toBe("ana@loja.com"));
    const second = renderHook(() => useSignedInEmail());
    await waitFor(() => expect(second.result.current).toBe("ana@loja.com"));

    expect(request).toHaveBeenCalledTimes(1);
  });
});
