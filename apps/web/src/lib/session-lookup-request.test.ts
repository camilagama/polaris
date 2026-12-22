import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionLookup, type SessionLookup } from "./session-lookup";

function setup(answer: () => Response | Promise<Response>) {
  const load = vi.fn(async (_input: string, _init?: RequestInit) => answer());
  const lookup: SessionLookup = createSessionLookup({
    fetch: load,
    now: () => 1_000_000,
  });
  return { load, lookup };
}

describe("the request of the session lookup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("never reads the HTTP cache and sends only this origin's cookie", async () => {
    const t = setup(() => Response.json({ user: { id: "user-1" } }));
    await t.lookup.read();
    const init = t.load.mock.calls[0]?.[1];
    expect(init?.cache).toBe("no-store");
    expect(init?.credentials).toBe("same-origin");
  });

  it("gives the request up after 4 s, so a lie-fi connection does not hold the start of the app", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const t = setup(() => Response.json({ user: { id: "user-1" } }));
    await t.lookup.read();
    expect(timeout).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(4000);
    expect(t.load.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps nothing of a body that has no user, not even the token", async () => {
    const t = setup(() =>
      Response.json({ session: { id: "session-1", token: "secret-token" } })
    );
    const answer = await t.lookup.read();
    expect(answer).toEqual({ body: {}, status: 200 });
    expect(JSON.stringify(answer)).not.toContain("secret-token");
  });

  it("does not let a call after forget() join a lookup that was already in flight", async () => {
    const answers: ((response: Response) => void)[] = [];
    const t = setup(
      () =>
        new Promise<Response>((resolve) => {
          answers.push(resolve);
        })
    );
    const before = t.lookup.read();
    t.lookup.forget();
    const after = t.lookup.read();
    expect(t.load).toHaveBeenCalledTimes(2);
    answers[0]?.(Response.json({ user: { id: "old" } }));
    answers[1]?.(Response.json({ user: { id: "new" } }));
    expect((await before).body).toEqual({ user: { id: "old" } });
    expect((await after).body).toEqual({ user: { id: "new" } });
  });
});
