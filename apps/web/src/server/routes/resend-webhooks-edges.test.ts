import type { ActivationEmailEventRecorder } from "@polaris/db/activation-email-events";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activationSuppressionHmac,
  activationSuppressionKeyId,
} from "../activation/suppression";
import type { ServerEnv, WorkerBindings } from "../environment";
import { requestIdMiddleware } from "../middleware/request-id";
import { createResendWebhookRoutes } from "./resend-webhooks";

const NOW = new Date("2026-11-17T15:00:00.000Z");
const NOW_SECONDS = String(Math.floor(NOW.getTime() / 1000));
const KEY_TEXT = "webhook-signing-key-0123456789-abc";
const WEBHOOK_SECRET = `whsec_${btoa(KEY_TEXT)}`;
const SUPPRESSION_SECRET = "suppression-secret-0123456789-abcdefgh";
const EVENT_ID = "msg_2abcDEF123456789";
const REQUEST_ID = "0199c2d0-0000-7000-8000-0000000000b2";
const ADDRESS = "ana@exemplo.com";
const UNSHAPED_EVENT_ID = "_msg_2abcDEF123456789";

const BINDINGS = {
  ACTIVATION_SUPPRESSION_HMAC_SECRET: SUPPRESSION_SECRET,
  BILLING_HYPERDRIVE: { connectionString: "postgresql://billing.invalid/db" },
  RESEND_WEBHOOK_SECRET: WEBHOOK_SECRET,
} as unknown as WorkerBindings;

const encoder = new TextEncoder();

async function sign(
  body: string,
  eventId = EVENT_ID
): Promise<Record<string, string>> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(KEY_TEXT),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(`${eventId}.${NOW_SECONDS}.${body}`)
    )
  );
  return {
    "svix-id": eventId,
    "svix-signature": `v1,${btoa(String.fromCharCode(...mac))}`,
    "svix-timestamp": NOW_SECONDS,
    "x-request-id": REQUEST_ID,
  };
}

function fakeRecorder(
  outcome:
    | { duplicate: true }
    | { duplicate: false; stopped: boolean; suppressed: number } = {
    duplicate: false,
    stopped: false,
    suppressed: 3,
  },
  fail = false
) {
  const record = vi.fn(() =>
    fail ? Promise.reject(new Error("database down")) : Promise.resolve(outcome)
  );
  const close = vi.fn(() => Promise.resolve());
  return { close, record } satisfies ActivationEmailEventRecorder;
}

function setup(
  options: {
    bindings?: Partial<Record<keyof WorkerBindings, unknown>>;
    recorder?: ReturnType<typeof fakeRecorder>;
    withNow?: boolean;
  } = {}
) {
  const recorder = options.recorder ?? fakeRecorder();
  const createRecorder = vi.fn(() => recorder);
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.route(
    "/",
    createResendWebhookRoutes(
      options.withNow === false
        ? { createRecorder }
        : { createRecorder, now: () => NOW }
    )
  );
  const bindings = { ...BINDINGS, ...options.bindings } as WorkerBindings;
  const sendSigned = async (body: string, eventId = EVENT_ID) =>
    app.fetch(
      new Request("https://polaris.example.invalid/webhooks/email/resend", {
        body,
        headers: await sign(body, eventId),
        method: "POST",
      }),
      bindings
    );
  return { createRecorder, recorder, sendSigned };
}

const eventOf = (type: string, data: unknown) =>
  JSON.stringify({ created_at: "2026-11-17T14:59:00Z", data, type });
const complained = (data: unknown) => eventOf("email.complained", data);
const bounced = (data: unknown) => eventOf("email.bounced", data);

type LogLine = Record<string, unknown>;

function logLineOf(first: unknown): Record<string, unknown> {
  if (typeof first === "string") {
    try {
      return JSON.parse(first) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return typeof first === "object" && first !== null
    ? (first as Record<string, unknown>)
    : {};
}

function captureLogs() {
  const spies = [
    vi.spyOn(console, "error").mockImplementation(() => undefined),
    vi.spyOn(console, "info").mockImplementation(() => undefined),
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
  ];
  return (): LogLine[] =>
    spies.flatMap((spy) =>
      spy.mock.calls.map((callArguments) => {
        const [first] = callArguments as unknown[];
        return logLineOf(first);
      })
    );
}

const lineOf = (lines: LogLine[], event: string) =>
  lines.find((line) => line.event === event || line.message === event);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("every answer carries the request ID", () => {
  it.each([
    [
      "a delivery recorded",
      async () => setup().sendSigned(complained({ to: [ADDRESS] })),
    ],
    [
      "a duplicate delivery",
      async () =>
        setup({ recorder: fakeRecorder({ duplicate: true }) }).sendSigned(
          complained({ to: [ADDRESS] })
        ),
    ],
    [
      "a delivery nothing is written for",
      async () => setup().sendSigned(eventOf("email.delivered", {})),
    ],
    ["a body that is not an object", async () => setup().sendSigned("[1,2]")],
    [
      "a database that fails",
      async () =>
        setup({ recorder: fakeRecorder(undefined, true) }).sendSigned(
          complained({ to: [ADDRESS] })
        ),
    ],
    [
      "a delivery that cannot be served",
      async () =>
        setup({ bindings: { RESEND_WEBHOOK_SECRET: undefined } }).sendSigned(
          complained({ to: [ADDRESS] })
        ),
    ],
  ])("%s", async (_label, send) => {
    captureLogs();
    const response = await send();
    const body = (await response.json()) as { requestId?: string };
    expect(body.requestId).toBe(response.headers.get("x-request-id"));
    expect(body.requestId).toBeTruthy();
  });
});

describe("the answer of each outcome", () => {
  it("says a repeated delivery is a duplicate, received once", async () => {
    captureLogs();
    const response = await setup({
      recorder: fakeRecorder({ duplicate: true }),
    }).sendSigned(complained({ to: [ADDRESS] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      duplicate: true,
      received: 1,
    });
  });

  it("says a first delivery is not a duplicate, received once", async () => {
    captureLogs();
    const response = await setup().sendSigned(complained({ to: [ADDRESS] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      duplicate: false,
      received: 1,
    });
  });

  it("says an event nothing is written for was ignored, received once", async () => {
    captureLogs();
    const response = await setup().sendSigned(
      eventOf("email.delivered", { to: [ADDRESS] })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ignored: true,
      received: 1,
    });
  });

  it("answers 200 received once to a signed body that is not an object", async () => {
    captureLogs();
    const response = await setup().sendSigned("[1,2]");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ received: 1 });
  });

  it("answers 503 with its own code when the database fails", async () => {
    captureLogs();
    const response = await setup({
      recorder: fakeRecorder(undefined, true),
    }).sendSigned(complained({ to: [ADDRESS] }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "resend_webhook_unavailable" },
    });
  });

  it.each([
    ["the webhook's secret", { RESEND_WEBHOOK_SECRET: undefined }],
    ["the database", { BILLING_HYPERDRIVE: undefined }],
    [
      "the suppression's secret",
      { ACTIVATION_SUPPRESSION_HMAC_SECRET: undefined },
    ],
  ])(
    "answers 503 with its own code when %s is missing",
    async (_label, bindings) => {
      captureLogs();
      const response = await setup({ bindings }).sendSigned(
        complained({ to: [ADDRESS] })
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: { code: "resend_webhook_not_configured" },
      });
    }
  );
});

describe("what the log says of a delivery", () => {
  it.each([
    ["webhook_secret", { RESEND_WEBHOOK_SECRET: undefined }],
    ["database", { BILLING_HYPERDRIVE: undefined }],
    ["suppression_secret", { ACTIVATION_SUPPRESSION_HMAC_SECRET: undefined }],
  ])(
    "names %s as the reason a delivery cannot be served",
    async (reason, bindings) => {
      const lines = captureLogs();
      await setup({ bindings }).sendSigned(complained({ to: [ADDRESS] }));
      expect(lineOf(lines(), "resend_webhook_not_configured")).toMatchObject({
        reason,
      });
    }
  );

  it("logs a duplicate without an event ID that has not the shape of an opaque one", async () => {
    const lines = captureLogs();
    await setup({ recorder: fakeRecorder({ duplicate: true }) }).sendSigned(
      complained({ to: [ADDRESS] }),
      UNSHAPED_EVENT_ID
    );
    const line = lineOf(lines(), "resend_webhook_recorded");
    expect(line).toMatchObject({ duplicate: true, kind: "complaint" });
    expect(JSON.stringify(line)).not.toContain(UNSHAPED_EVENT_ID);
  });

  it("logs a first delivery with what the database stopped and suppressed, without an event ID that has not the shape of an opaque one", async () => {
    const lines = captureLogs();
    await setup({
      recorder: fakeRecorder({
        duplicate: false,
        stopped: true,
        suppressed: 3,
      }),
    }).sendSigned(complained({ to: [ADDRESS] }), UNSHAPED_EVENT_ID);
    const all = lines();
    const recorded = lineOf(all, "resend_webhook_recorded");
    expect(recorded).toMatchObject({
      duplicate: false,
      kind: "complaint",
      stopped: true,
      suppressed: 3,
    });
    expect(JSON.stringify(recorded)).not.toContain(UNSHAPED_EVENT_ID);
    const stopped = lineOf(all, "activation_series_stopped");
    expect(stopped).toMatchObject({ requestId: REQUEST_ID, stopped: true });
    expect(JSON.stringify(stopped)).not.toContain(UNSHAPED_EVENT_ID);
  });

  it("logs a first delivery that stopped nothing as not stopped", async () => {
    const lines = captureLogs();
    await setup({
      recorder: fakeRecorder({
        duplicate: false,
        stopped: false,
        suppressed: 0,
      }),
    }).sendSigned(bounced({ bounce: { type: "Permanent" }, to: [ADDRESS] }));
    expect(lineOf(lines(), "resend_webhook_recorded")).toMatchObject({
      kind: "bounce",
      stopped: false,
      suppressed: 0,
    });
  });

  it("logs a database failure as a 503", async () => {
    const lines = captureLogs();
    await setup({ recorder: fakeRecorder(undefined, true) }).sendSigned(
      complained({ to: [ADDRESS] })
    );
    expect(
      lines().some(
        (line) => line.httpStatus === 503 && line.requestId === REQUEST_ID
      )
    ).toBe(true);
  });

  it("says a body that parses to a non-object is not an object", async () => {
    const lines = captureLogs();
    await setup().sendSigned("[1,2]");
    expect(lineOf(lines(), "resend_webhook_unreadable")).toMatchObject({
      error: "NotAnObject",
    });
  });

  it("logs a body that does not parse by the name of the error, never its message", async () => {
    const lines = captureLogs();
    await setup().sendSigned('{"secret": ana@exemplo.com');
    const line = lineOf(lines(), "resend_webhook_unreadable");
    expect(line).toMatchObject({ error: "SyntaxError" });
    expect(JSON.stringify(line)).not.toContain("ana@exemplo.com");
  });
});

describe("the addresses of one delivery", () => {
  it("writes one HMAC for an address that appears twice, normalized", async () => {
    captureLogs();
    const fixture = setup();
    await fixture.sendSigned(
      complained({ to: [ADDRESS, ADDRESS.toUpperCase()] })
    );
    const [call] = fixture.recorder.record.mock.calls as unknown as [
      [{ hmacs: Uint8Array[] }],
    ];
    expect(call[0].hmacs).toHaveLength(1);
    expect(Array.from(call[0].hmacs[0] ?? [])).toEqual(
      Array.from(await activationSuppressionHmac(SUPPRESSION_SECRET, ADDRESS))
    );
  });

  it("keeps the key ID of the secret in force with the record", async () => {
    captureLogs();
    const fixture = setup();
    await fixture.sendSigned(complained({ to: [ADDRESS] }));
    const [call] = fixture.recorder.record.mock.calls as unknown as [
      [{ keyId: string }],
    ];
    expect(call[0].keyId).toBe(
      await activationSuppressionKeyId(SUPPRESSION_SECRET)
    );
  });
});

describe("the clock", () => {
  it("checks the signature against the current time when no clock is given", async () => {
    captureLogs();
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const response = await setup({ withNow: false }).sendSigned(
      complained({ to: [ADDRESS] })
    );
    expect(response.status).toBe(200);
  });
});
