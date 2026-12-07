import type { PolarisRpcClient } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import type { SessionLookup } from "../../lib/session-lookup";
import { createRpcRuntimeApi } from "./runtime-api";

function apiAnswering(status: number) {
  const session: SessionLookup = {
    forget: () => undefined,
    read: async () => ({
      body: { session: { id: "s1" }, user: { id: "u1" } },
      status,
    }),
  };
  return createRpcRuntimeApi({} as PolarisRpcClient, session);
}

function readSignedInSession(status: number) {
  const read = apiAnswering(status).signedInSession;
  if (read === undefined) {
    throw new Error("the runtime api has no signedInSession");
  }
  return read();
}

describe("a session answer that is not a success and not one the runtime knows", () => {
  it.each([
    ["an informational answer", 199],
    ["a redirect", 300],
    ["a missing page", 404],
    ["a bad request", 400],
  ])(
    "is read as the session being unavailable for %s",
    async (_label, status) => {
      await expect(readSignedInSession(status)).rejects.toThrow(
        "session_unavailable"
      );
    }
  );

  it("names the user and the session for a 200", async () => {
    expect(await readSignedInSession(200)).toEqual({
      sessionId: "s1",
      userId: "u1",
    });
  });

  it("names the user and the session for a 299", async () => {
    expect(await readSignedInSession(299)).toEqual({
      sessionId: "s1",
      userId: "u1",
    });
  });
});
