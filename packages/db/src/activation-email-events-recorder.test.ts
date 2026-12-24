import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createActivationEmailEventRecorder,
  parseActivationEmailEventOutcome,
} from "./activation-email-events";

const pool = vi.hoisted(() => ({
  end: vi.fn(),
  on: vi.fn(),
  options: vi.fn(),
  query: vi.fn(),
}));

vi.mock("pg", () => ({
  Pool: class {
    end = pool.end;
    on = pool.on;
    query = pool.query;
    constructor(options: unknown) {
      pool.options(options);
    }
  },
}));

const URL = "postgresql://billing@db.invalid/polaris";

beforeEach(() => {
  vi.resetAllMocks();
  pool.query.mockResolvedValue({
    rows: [{ outcome: { duplicate: false, stopped: true, suppressed: 2 } }],
  });
});

describe("the recorder of the provider's webhook", () => {
  it("connects where it was told, with a deadline to connect and one per statement", () => {
    createActivationEmailEventRecorder(URL);

    expect(pool.options).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        connectionString: URL,
        connectionTimeoutMillis: 5000,
        query_timeout: 5000,
      })
    );
    // without this listener an error on an idle connection is uncaught
    expect(pool.on).toHaveBeenCalledWith("error", expect.any(Function));
  });

  it("sends the event, the kind, the key and every HMAC in hexadecimal, and answers what the database did", async () => {
    const recorder = createActivationEmailEventRecorder(URL);

    const outcome = await recorder.record({
      eventId: "msg_1",
      hmacs: [new Uint8Array([0, 15, 255]), new Uint8Array([171, 1])],
      keyId: "k1",
      kind: "complaint",
    });

    expect(outcome).toEqual({
      duplicate: false,
      stopped: true,
      suppressed: 2,
    });
    const [statement, values] = pool.query.mock.calls[0] ?? [];
    expect(statement.replace(/\s+/g, " ")).toBe(
      "SELECT public.activation_record_email_event( $1::text, $2::text, $3::text, ARRAY(SELECT pg_catalog.decode(hex, 'hex') FROM unnest($4::text[]) AS hex) ) AS outcome"
    );
    expect(values).toEqual(["msg_1", "complaint", "k1", ["000fff", "ab01"]]);
  });

  it("reads an event that suppressed no new address", () => {
    expect(
      parseActivationEmailEventOutcome({
        duplicate: false,
        stopped: false,
        suppressed: 0,
      })
    ).toEqual({ duplicate: false, stopped: false, suppressed: 0 });
  });

  it("ends its connection when closed", async () => {
    await createActivationEmailEventRecorder(URL).close();

    expect(pool.end).toHaveBeenCalledOnce();
  });
});
