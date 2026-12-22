import type { RawActivationFunnel } from "@polaris/contracts/admin-activation-funnel";
import type { PlatformCapability } from "@polaris/domain/admin/platform-capabilities";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  activationFunnelRoutes,
  createReadLimiter,
  percent,
} from "./activation-funnel-routes";
import type { AdminEnv } from "./app";

const HOUR_MS = 3_600_000;
const suppressed = { state: "suppressed" as const };
const week = { inProgress: true, week: "2026-W43", weekStart: "2026-10-19" };

const oneWeek: RawActivationFunnel = {
  activeStores: [{ ...week, stores: suppressed }],
  cohorts: [
    {
      ...week,
      activatedIn7Days: suppressed,
      retention: { week2: suppressed, week3: suppressed, week5: suppressed },
      stores: suppressed,
      timeToFirstSale: {
        after7Days: suppressed,
        upTo1Day: suppressed,
        upTo1Hour: suppressed,
        upTo7Days: suppressed,
        upTo10Minutes: suppressed,
      },
      withFirstProduct: suppressed,
      withFirstSale: suppressed,
      withoutSale: suppressed,
    },
  ],
  generatedAt: "2026-10-27T14:05:07-03:00",
  internalStoresExcluded: 0,
  k: 5,
  signups: [{ ...week, accounts: suppressed, withStore: suppressed }],
  timezone: "America/Sao_Paulo",
  weeks: 1,
};

/** The router alone, for a role that holds only `platform:read`. */
function ask(answer: RawActivationFunnel) {
  const held: PlatformCapability = "platform:read";
  const app = new Hono<AdminEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", { id: "operator-1" } as never);
    await next();
  });
  app.route(
    "/",
    activationFunnelRoutes(
      { read: () => Promise.resolve(answer) },
      (capability) => async (context, next) => {
        if (capability !== held) {
          return context.json({ error: "forbidden" }, 403);
        }
        await next();
      },
      vi.fn()
    )
  );
  return app.request("https://admin.example.invalid/funnel?weeks=1");
}

describe("the funnel's answer", () => {
  it("is read with platform:read", async () => {
    expect((await ask(oneWeek)).status).toBe(200);
  });

  it.each(["cohorts", "signups"] as const)(
    "is refused when it has fewer %s than the weeks asked",
    async (list) => {
      expect((await ask({ ...oneWeek, [list]: [] })).status).toBe(500);
    }
  );

  it("is 100 percent when every store of the whole is in the part", () => {
    const five = { reason: null, value: 5 };

    expect(percent(five, five)).toEqual({ reason: null, value: 100 });
  });
});

describe("the hourly limit of reads", () => {
  it("never tells the operator to come back before the window opens", () => {
    let at = 0;
    const limiter = createReadLimiter(1, () => at);
    limiter.take("operator-1");
    at = HOUR_MS - 1400;

    expect(limiter.take("operator-1")).toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    });
  });
});
