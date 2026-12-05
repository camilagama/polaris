import { afterEach, describe, expect, it, vi } from "vitest";
import { logServerError } from "./server-log";

function logged(error: unknown) {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  logServerError({
    error,
    method: "POST",
    requestId: "req-1",
    route: "/rpc/sale/confirm",
    status: 500,
  });
  expect(spy).toHaveBeenCalledOnce();
  return spy.mock.calls[0]?.[0] as Record<string, unknown>;
}

/** An error with the code `code`, whose cause is `cause`. */
const coded = (code: string, cause?: unknown) =>
  Object.assign(new Error("message"), { cause, code });

describe("the causes in the line of a server error", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("follows the chain of causes for four errors in all, and no further", () => {
    const chain = coded(
      "E1",
      coded("E2", coded("E3", coded("E4", coded("E5", coded("E6")))))
    );

    const entry = logged(chain);

    expect(entry.errorCode).toBe("E1");
    expect(entry.causes).toEqual([
      expect.objectContaining({ errorCode: "E2" }),
      expect.objectContaining({ errorCode: "E3" }),
      expect.objectContaining({ errorCode: "E4" }),
    ]);
  });

  it.each([
    ["no cause", coded("E1")],
    ["a cause that is null", coded("E1", null)],
  ])("has no causes for an error with %s", (_name, error) => {
    const entry = logged(error);

    expect(entry).not.toHaveProperty("causes");
  });

  it("logs a null thrown as an error, without throwing in the handler of errors", () => {
    const entry = logged(null);

    expect(entry).toMatchObject({
      errorClass: "NonObjectError",
      event: "server_error",
    });
    expect(entry).not.toHaveProperty("causes");
  });
});
