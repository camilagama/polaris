import { describe, expect, it, vi } from "vitest";
import { createSessionLookup } from "./session-lookup";

const answer = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const lookupWith = (load: () => Promise<Response>, now = () => 0) =>
  createSessionLookup({ fetch: load, now });

const ana = { session: { id: "s1" }, user: { email: "a@b.c", id: "ana" } };

describe("lastUserId", () => {
  it("é o usuário da última resposta com sessão, sem pedir nada e de qualquer idade", async () => {
    let time = 0;
    const load = vi.fn(() => answer(ana));
    const lookup = lookupWith(load, () => time);
    expect(lookup.lastUserId()).toBeUndefined();

    await lookup.read();
    time = 3_600_000;

    expect(lookup.lastUserId()).toBe("ana");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("some quando a sessão é esquecida", async () => {
    const lookup = lookupWith(() => answer(ana));
    await lookup.read();

    lookup.forget();

    expect(lookup.lastUserId()).toBeUndefined();
  });

  it.each([
    ["diz que não há sessão", null, 200],
    ["recusa", {}, 401],
  ])("some quando o servidor %s", async (_name, body, status) => {
    const load = vi.fn(() => answer(ana));
    const lookup = lookupWith(load);
    await lookup.read();
    load.mockImplementation(() => answer(body, status));

    await lookup.read({ fresh: true });

    expect(lookup.lastUserId()).toBeUndefined();
  });
});
