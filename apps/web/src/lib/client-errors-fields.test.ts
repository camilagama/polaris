import { describe, expect, it, vi } from "vitest";
import {
  type ClientErrorEnvironment,
  clientErrorEvent,
  clientErrorRouteId,
  createClientErrorReporter,
} from "./client-errors";

/**
 * The edges of the fields of the event of an error of the browser: the screen when the address does not say it is a
 * phone, the code and the status of an oRPC error, the stack and the release that come with spaces, and the
 * signature that tells two failures apart by the piece of their first position. No network and no clock.
 */
const ORIGIN = "https://app.example";

const addressOf = (
  address: { pathname: string; phone?: boolean; search: string },
  release?: string
) => ({
  address: () => address,
  origin: () => ORIGIN,
  release,
});

const eventOf = (error: unknown, release?: string) =>
  clientErrorEvent(
    error,
    { kind: "error" },
    addressOf({ pathname: "/", search: "" }, release)
  );

function errorWithStack(...lines: string[]) {
  const error = new TypeError("x");
  error.stack = lines.join("");
  return error;
}

describe("the screen when the address does not say it is a phone", () => {
  it("names the first tab of Configurações, as on a desktop", () => {
    expect(clientErrorRouteId("/configuracoes", "")).toBe(
      "settings:formas-de-receber"
    );
    const event = clientErrorEvent(
      new Error("x"),
      { kind: "error" },
      addressOf({ pathname: "/configuracoes", search: "" })
    );
    expect(event.routeId).toBe("settings:formas-de-receber");
  });
});

describe("the code and the status of an oRPC error", () => {
  const send = (error: unknown) => {
    const sent = vi.fn<(body: string) => void>();
    const environment: ClientErrorEnvironment = {
      address: () => ({ pathname: "/", search: "" }),
      enabled: true,
      online: () => true,
      origin: () => ORIGIN,
      release: undefined,
      send: sent,
      sentry: { active: () => false, reportRender: () => undefined },
    };
    createClientErrorReporter(environment)(error, { kind: "error" });
    return JSON.parse(String(sent.mock.calls[0]?.[0])) as Record<
      string,
      unknown
    >;
  };

  it.each([
    ["a code and no status", { code: "CONFLICT" }],
    ["a status and no code", { status: 409 }],
  ])("reads nothing from %s", (_name, error) => {
    const body = send(error);
    expect(body).not.toHaveProperty("code");
    expect(body).not.toHaveProperty("status");
  });

  it.each([
    [400, true],
    [599, true],
    [399, false],
    [600, false],
    [400.5, false],
  ])("a status of %s is kept: %s", (status, kept) => {
    const body = send({ code: "CONFLICT", status });
    expect(body.code).toBe("CONFLICT");
    if (kept) {
      expect(body.status).toBe(status);
    } else {
      expect(body).not.toHaveProperty("status");
    }
  });
});

describe("a stack and a release that come with spaces", () => {
  const position = `${ORIGIN}/assets/sale-form-model-BX3k9a1Z.js:12:34`;

  it.each([
    ["a carriage return", "\r\n"],
    ["trailing spaces", "  \n"],
  ])("still finds the position of a line that ends with %s", (_name, end) => {
    const event = eventOf(
      errorWithStack("TypeError: x", end, `    at f (${position})`, end)
    );
    expect(event.frames).toEqual(["sale-form-model-BX3k9a1Z.js:12:34"]);
  });

  it("keeps a release written with spaces around it, in lowercase", () => {
    expect(eventOf(new Error("x"), " 9B3D37E ").release).toBe("9b3d37e");
  });
});

describe("the same failure in one page load, by the piece of its first position", () => {
  const reportAll = (...errors: Error[]) => {
    const sent = vi.fn<(body: string) => void>();
    const report = createClientErrorReporter({
      address: () => ({ pathname: "/sales", search: "" }),
      enabled: true,
      online: () => true,
      origin: () => ORIGIN,
      release: undefined,
      send: sent,
      sentry: { active: () => false, reportRender: () => undefined },
    });
    for (const error of errors) {
      report(error, { kind: "error" });
    }
    return sent.mock.calls.length;
  };
  const at = (file: string) =>
    errorWithStack(`    at f (${ORIGIN}/assets/${file}.js:1:2)`);

  it("sends both when the first position is in another piece, or when one of them has no position", () => {
    expect(
      reportAll(at("sale-form-model-AAAAAAAA"), at("sale-list-model-BBBBBBBB"))
    ).toBe(2);
    expect(
      reportAll(at("sale-form-model-AAAAAAAA"), errorWithStack("TypeError: x"))
    ).toBe(2);
  });

  it("sends one when only the hash of the piece differs (another build)", () => {
    expect(
      reportAll(at("sale-form-model-AAAAAAAA"), at("sale-form-model-CCCCCCCC"))
    ).toBe(1);
  });
});
