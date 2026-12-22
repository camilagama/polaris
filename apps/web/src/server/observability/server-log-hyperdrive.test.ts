import { afterEach, describe, expect, it, vi } from "vitest";
import { logServerError, type ServerErrorLogInput } from "./server-log";

function logged(error: unknown, extra: ServerErrorLogInput["extra"] = {}) {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  logServerError({
    error,
    extra,
    method: "POST",
    requestId: "req-1",
    route: "/rpc/billing/startCheckout",
    status: 503,
  });
  expect(spy).toHaveBeenCalledOnce();
  return spy.mock.calls[0]?.[0] as Record<string, unknown>;
}

const driverError = (code: string, message: unknown) =>
  Object.assign(new Error("replaced below"), { code, message });

const wrapped = (cause: unknown) => new Error("Failed query", { cause });

const table = [
  ["Failed to acquire a connection from the pool.", "pool_acquire_timeout"],
  ["Server connection attempt failed: connection refused", "origin_refused"],
  ["Internal error.", "hyperdrive_internal"],
  ["Something Hyperdrive never said before", "unknown_58000"],
] as const;

const positions = [
  ["on top", (error: unknown) => error],
  ["as the cause", wrapped],
  ["two causes deep", (error: unknown) => wrapped(wrapped(error))],
] as const;

describe("logServerError reason for the Hyperdrive SQLSTATE 58000", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe.each(positions)("with the driver error %s", (_position, place) => {
    it.each(table)("reads %j as %s", (message, reason) => {
      const entry = logged(place(driverError("58000", message)));

      expect(entry).toMatchObject({ reason, sqlState: "58000" });
      expect(JSON.stringify(entry)).not.toContain(message);
    });
  });

  it.each([
    "the pool: Failed to acquire a connection from the pool",
    "upstream Server connection attempt failed",
    "Unexpected Internal error",
  ])("only matches the start of the message: %j", (message) => {
    const entry = logged(driverError("58000", message));

    expect(entry.reason).toBe("unknown_58000");
  });

  it.each([undefined, null, 42, { toString: () => "Internal error" }])(
    "reads a message that is not text (%j) as unknown",
    (message) => {
      const entry = logged(driverError("58000", message));

      expect(entry.reason).toBe("unknown_58000");
    }
  );

  it("compares the message of the 58000 error, not of the wrapper", () => {
    const entry = logged(
      new Error("Internal error", {
        cause: driverError(
          "58000",
          "Failed to acquire a connection from the pool."
        ),
      })
    );

    expect(entry.reason).toBe("pool_acquire_timeout");
  });

  it.each(["08006", "53300", "58030", "XX000"])(
    "gives the SQLSTATE %s no reason",
    (code) => {
      const entry = logged(wrapped(driverError(code, "Internal error")));

      expect(entry.sqlState).toBe(code);
      expect(entry).not.toHaveProperty("reason");
    }
  );

  it("gives no reason when another SQLSTATE comes first in the chain", () => {
    const entry = logged(
      Object.assign(driverError("08006", "lost"), {
        cause: driverError("58000", "Internal error"),
      })
    );

    expect(entry.sqlState).toBe("08006");
    expect(entry).not.toHaveProperty("reason");
  });

  it("gives an error without SQLSTATE no reason", () => {
    const entry = logged(new Error("Internal error"));

    expect(entry).not.toHaveProperty("reason");
  });

  it("keeps the reason the caller sent", () => {
    const entry = logged(wrapped(driverError("58000", "Internal error")), {
      reason: "caller_reason",
    });

    expect(entry.reason).toBe("caller_reason");
  });

  it("lets no part of the message out in any field", () => {
    // the logger's redaction masks the first three by itself; the names only stay out if the message is never written
    const planted = [
      "123.456.789-09",
      "maria.falsa@example.com",
      "postgres://app:senha-falsa@db.example.com:5432/loja",
      "Maria Falsa",
      "Cafeteira Modelo X",
    ];
    const details = planted.join(" ");

    for (const [prefix] of table) {
      const entry = logged(
        wrapped(driverError("58000", `${prefix} ${details}`))
      );
      const written = JSON.stringify(entry);

      for (const secret of [...planted, "senha-falsa"]) {
        expect(written).not.toContain(secret);
      }
      expect(written).not.toContain(prefix);
      vi.restoreAllMocks();
    }
  });
});
