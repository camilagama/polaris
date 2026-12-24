import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACTIVATION_OPT_OUT_STATEMENT,
  createActivationOptOutWriter,
} from "./activation-opt-out";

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
  pool.query.mockResolvedValue({ rows: [] });
});

describe("the writer of the page that stops the tips", () => {
  it("connects where it was told, with a deadline to connect and one per statement", () => {
    createActivationOptOutWriter(URL);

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

  it("records the person it was given", async () => {
    await createActivationOptOutWriter(URL).record("user-7");

    expect(pool.query).toHaveBeenCalledExactlyOnceWith(
      ACTIVATION_OPT_OUT_STATEMENT,
      ["user-7"]
    );
  });

  it("fails when the write fails, so the page does not say it stopped", async () => {
    pool.query.mockRejectedValue(new Error("connection_lost"));

    await expect(
      createActivationOptOutWriter(URL).record("user-7")
    ).rejects.toThrow("connection_lost");
  });

  it("ends its connection when closed", async () => {
    await createActivationOptOutWriter(URL).close();

    expect(pool.end).toHaveBeenCalledOnce();
  });
});
