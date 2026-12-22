import { describe, expect, it, vi } from "vitest";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function freshIsolate() {
  vi.resetModules();
  return await import("./isolate");
}

describe("countIsolateInvocation", () => {
  it("calls the first invocation of an isolate the first, the cold one", async () => {
    const { countIsolateInvocation } = await freshIsolate();

    expect(countIsolateInvocation().seq).toBe(1);
  });

  it("counts one by one and keeps the id of the isolate while it lives", async () => {
    const { countIsolateInvocation } = await freshIsolate();

    const first = countIsolateInvocation();
    const second = countIsolateInvocation();
    const third = countIsolateInvocation();

    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3]);
    expect(first.id).toMatch(UUID);
    expect(second.id).toBe(first.id);
    expect(third.id).toBe(first.id);
  });

  it("gives a new isolate its own id and starts its count again", async () => {
    const one = (await freshIsolate()).countIsolateInvocation();
    const other = (await freshIsolate()).countIsolateInvocation();

    expect(other.id).not.toBe(one.id);
    expect(other.seq).toBe(1);
  });
});
