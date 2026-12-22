import type { PolarisRpcClient } from "@polaris/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionUnreachableError } from "./offline-runtime";
import { createRpcRuntimeApi } from "./runtime-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a session whose user has no id", () => {
  it("is no session: an empty id never names someone who is signed in", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({ user: { id: "" } })))
    );
    const api = createRpcRuntimeApi({} as PolarisRpcClient);

    expect(await api.sessionUserId()).toBeNull();
    expect(await api.signedInSession?.()).toBeNull();
  });
});

describe("a session read that could not reach the server", () => {
  it("keeps the failure that stopped it as the cause", async () => {
    const failure = new TypeError("Failed to fetch");
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(failure))
    );
    const api = createRpcRuntimeApi({} as PolarisRpcClient);

    const error = await api.sessionUserId().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SessionUnreachableError);
    expect((error as SessionUnreachableError).cause).toBe(failure);
  });
});

describe("sending the queue", () => {
  it("sends the commands to the organization the runtime was opened for", async () => {
    const push = vi.fn(() => Promise.resolve({ results: [] }));
    const client = { sync: { push } } as unknown as PolarisRpcClient;
    const api = createRpcRuntimeApi(client);
    const commands = [{ id: "cmd-1" }] as never;

    await api.push("org-1")({ commands } as never);

    expect(push).toHaveBeenCalledWith({ commands, organizationId: "org-1" });
  });
});
