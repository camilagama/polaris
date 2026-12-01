import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("pg", () => ({
  Pool: class {
    on() {
      return this;
    }
    query = mocks.query;
    end() {
      return Promise.resolve();
    }
  },
}));

const { createBillingStore } = await import("./billing-store");

const connection = "postgres://gate:secret@127.0.0.1:1/none";

describe("freezeActivationReturns: one call of the function of the database, counts only", () => {
  beforeEach(() => {
    mocks.query.mockReset();
  });

  it("calls activation_return_freeze() once, with no argument, and counts the weeks it wrote and the suppressed ones", async () => {
    mocks.query.mockResolvedValue({
      rows: [
        { never_returned_stores: 7, returned_stores: 5 },
        { never_returned_stores: null, returned_stores: null },
      ],
    });

    await expect(
      createBillingStore(connection).freezeActivationReturns()
    ).resolves.toEqual({ frozen: 2, suppressed: 1 });

    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, values] = mocks.query.mock.calls[0] ?? [];
    expect(sql).toContain("public.activation_return_freeze()");
    expect(values).toBeUndefined();
  });

  it("a run with no week due answers zero written, and a failure reaches the caller as it came", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [] });
    await expect(
      createBillingStore(connection).freezeActivationReturns()
    ).resolves.toEqual({ frozen: 0, suppressed: 0 });

    const failure = Object.assign(new Error("permission denied"), {
      code: "42501",
    });
    mocks.query.mockRejectedValueOnce(failure);
    await expect(
      createBillingStore(connection).freezeActivationReturns()
    ).rejects.toBe(failure);
  });
});
