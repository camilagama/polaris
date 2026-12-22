import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rearmRenewalCancellations } from "./renewal-cancellation";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the warning of the hourly renewal cancellation retry", () => {
  it.each([
    ["only events written", { inserted: 3, rearmed: 0 }],
    ["only events sent back to pending", { inserted: 0, rearmed: 4 }],
  ])("is logged with the report for %s", async (_name, report) => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);

    await expect(
      rearmRenewalCancellations({
        rearmRenewalCancellations: () => Promise.resolve(report),
      })
    ).resolves.toEqual(report);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("billing_renewal_cancel_rearmed", report);
  });
});
