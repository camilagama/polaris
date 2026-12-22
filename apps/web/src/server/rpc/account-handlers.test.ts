import { call, ORPCError } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import type {
  readAcceptedLegalVersions,
  recordLegalAcceptance,
} from "../legal-acceptance";
import { createAccountRpcHandlers } from "./account-handlers";

const USER_ID = "session-user-handlers";
const REQUEST_ID = "0199c2d0-0000-7000-8000-0000000000a1";
const authConnection = { query: vi.fn() };
const database = { kind: "tenant-database" };
const request = new Request("https://polaris.example.invalid/rpc");
const bindings = {} as WorkerBindings;
const context = { bindings, request, requestId: REQUEST_ID };

class MappedError extends Error {}

function setup(options: { failure?: Error; recordGate?: Promise<void> } = {}) {
  const withAuthenticatedRequestContext = vi.fn(
    async (input: {
      bindings: unknown;
      operation: (
        database: unknown,
        session: { user: { id: string } },
        authConnection: unknown
      ) => Promise<unknown>;
      request: unknown;
    }) => {
      if (options.failure) {
        throw options.failure;
      }
      return await input.operation(
        database,
        { user: { id: USER_ID } },
        authConnection
      );
    }
  );
  const readAccepted = vi.fn<typeof readAcceptedLegalVersions>(async () => ({
    privacy: 1,
    terms: 1,
  }));
  const record = vi.fn<typeof recordLegalAcceptance>(async () => {
    await options.recordGate;
    return "recorded" as const;
  });
  const toRpcError = vi.fn((error: unknown): never => {
    if (error instanceof ORPCError) {
      throw error;
    }
    throw new MappedError("mapped", { cause: error });
  });
  const handlers = createAccountRpcHandlers({
    readAcceptedLegalVersions: readAccepted,
    recordLegalAcceptance: record,
    toRpcError,
    withAuthenticatedRequestContext: withAuthenticatedRequestContext as never,
  });
  return { handlers, readAccepted, record, toRpcError };
}

describe("account.legalStatus", () => {
  it("reads the versions of the session user through the authentication connection", async () => {
    const { handlers, readAccepted } = setup();
    await call(handlers.legalStatus, undefined, { context });
    expect(readAccepted).toHaveBeenCalledTimes(1);
    expect(readAccepted).toHaveBeenCalledWith(authConnection, USER_ID);
  });

  it("hands the failure to the router's error mapping", async () => {
    const failure = new Error("auth database down");
    const { handlers, toRpcError } = setup({ failure });
    await expect(
      call(handlers.legalStatus, undefined, { context })
    ).rejects.toBeInstanceOf(MappedError);
    expect(toRpcError).toHaveBeenCalledWith(failure);
  });
});

describe("account.acceptLegal", () => {
  const both = {
    documents: [
      { document: "terms" as const, version: 1 },
      { document: "privacy" as const, version: 1 },
    ],
  };

  it("rereads the versions of the session user after recording, on the authentication connection", async () => {
    const { handlers, readAccepted } = setup();
    await call(handlers.acceptLegal, both, { context });
    expect(readAccepted).toHaveBeenCalledTimes(1);
    expect(readAccepted).toHaveBeenCalledWith(authConnection, USER_ID);
  });

  it("waits for each record before it answers", async () => {
    let release: () => void = () => undefined;
    const recordGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { handlers, readAccepted } = setup({ recordGate });
    const answered = call(handlers.acceptLegal, both, { context });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readAccepted).not.toHaveBeenCalled();
    release();
    await answered;
    expect(readAccepted).toHaveBeenCalledTimes(1);
  });

  it("hands the failure to the router's error mapping", async () => {
    const failure = new Error("auth database down");
    const { handlers, toRpcError } = setup({ failure });
    await expect(
      call(handlers.acceptLegal, both, { context })
    ).rejects.toBeInstanceOf(MappedError);
    expect(toRpcError).toHaveBeenCalledWith(failure);
  });

  it("answers CONFLICT with the mismatch reason for a version that is not in force, recording nothing", async () => {
    const { handlers, record } = setup();
    await expect(
      call(
        handlers.acceptLegal,
        { documents: [{ document: "terms", version: 2 }] },
        { context }
      )
    ).rejects.toMatchObject({
      code: "CONFLICT",
      data: { reason: "legal_version_mismatch" },
    });
    expect(record).not.toHaveBeenCalled();
  });
});
