import { describe, expect, it } from "vitest";

import {
  ACTIVATION_FUNNEL_MINIMUM_STORES,
  ACTIVATION_FUNNEL_NOT_COUNTED,
  ACTIVATION_FUNNEL_TIMEZONE,
  activationFunnelResponse,
  rawActivationFunnel,
} from "./admin-activation-funnel";

const WEEK_LIMIT = 26;
const week = { inProgress: false, week: "2026-W45", weekStart: "2026-11-02" };

const rawShown = { state: "shown", value: 5 };
const rawBands = {
  after7Days: rawShown,
  upTo1Day: rawShown,
  upTo1Hour: rawShown,
  upTo7Days: rawShown,
  upTo10Minutes: rawShown,
};
const rawCohort = {
  ...week,
  activatedIn7Days: rawShown,
  retention: { week2: rawShown, week3: rawShown, week5: rawShown },
  stores: rawShown,
  timeToFirstSale: rawBands,
  withFirstProduct: rawShown,
  withFirstSale: rawShown,
  withoutSale: rawShown,
};

const shown = { reason: null, value: 5 };
const percent = { reason: null, value: 50 };
const cohort = {
  ...week,
  activatedIn7Days: shown,
  percent: {
    activatedIn7Days: percent,
    retentionWeek2: percent,
    retentionWeek3: percent,
    retentionWeek5: percent,
    withFirstProduct: percent,
    withFirstSale: percent,
  },
  retention: { week2: shown, week3: shown, week5: shown },
  stores: shown,
  timeToFirstSale: {
    after7Days: shown,
    upTo1Day: shown,
    upTo1Hour: shown,
    upTo7Days: shown,
    upTo10Minutes: shown,
  },
  withFirstProduct: shown,
  withFirstSale: shown,
  withoutSale: shown,
};

const rawFunnel = (over: Record<string, unknown> = {}) => ({
  activeStores: [{ ...week, stores: rawShown }],
  cohorts: [rawCohort],
  generatedAt: "2026-11-09T12:00:00.000Z",
  internalStoresExcluded: 0,
  k: ACTIVATION_FUNNEL_MINIMUM_STORES,
  signups: [{ ...week, accounts: rawShown, withStore: rawShown }],
  timezone: ACTIVATION_FUNNEL_TIMEZONE,
  weeks: 12,
  ...over,
});

const response = (over: Record<string, unknown> = {}) => ({
  activeStores: [{ ...week, stores: shown }],
  cohorts: [cohort],
  internalStoresExcluded: 0,
  minimumStores: ACTIVATION_FUNNEL_MINIMUM_STORES,
  notCounted: ACTIVATION_FUNNEL_NOT_COUNTED,
  signups: [
    { ...week, accounts: shown, percentWithStore: percent, withStore: shown },
  ],
  timezone: ACTIVATION_FUNNEL_TIMEZONE,
  updatedAt: "2026-11-09T12:00:00.000Z",
  weeks: 12,
  ...over,
});

const times = <T>(item: T, length: number): T[] =>
  Array.from({ length }, () => item);

describe("the window of the activation funnel, 26 weeks at most", () => {
  it("takes the base case of each shape", () => {
    expect(rawActivationFunnel.safeParse(rawFunnel()).success).toBe(true);
    expect(activationFunnelResponse.safeParse(response()).success).toBe(true);
  });

  it.each([
    ["activeStores", rawFunnel().activeStores[0], response().activeStores[0]],
    ["cohorts", rawCohort, cohort],
    ["signups", rawFunnel().signups[0], response().signups[0]],
  ])(
    "takes 26 weeks in %s and refuses 27, in what the function sends and in what the page gets",
    (key, rawItem, item) => {
      expect(
        rawActivationFunnel.safeParse(
          rawFunnel({ [key]: times(rawItem, WEEK_LIMIT) })
        ).success
      ).toBe(true);
      expect(
        rawActivationFunnel.safeParse(
          rawFunnel({ [key]: times(rawItem, WEEK_LIMIT + 1) })
        ).success
      ).toBe(false);
      expect(
        activationFunnelResponse.safeParse(
          response({ [key]: times(item, WEEK_LIMIT) })
        ).success
      ).toBe(true);
      expect(
        activationFunnelResponse.safeParse(
          response({ [key]: times(item, WEEK_LIMIT + 1) })
        ).success
      ).toBe(false);
    }
  );

  it("takes weeks from 1 to 26 and refuses 0 and 27", () => {
    for (const weeks of [1, WEEK_LIMIT]) {
      expect(rawActivationFunnel.safeParse(rawFunnel({ weeks })).success).toBe(
        true
      );
      expect(
        activationFunnelResponse.safeParse(response({ weeks })).success
      ).toBe(true);
    }
    for (const weeks of [0, WEEK_LIMIT + 1]) {
      expect(rawActivationFunnel.safeParse(rawFunnel({ weeks })).success).toBe(
        false
      );
      expect(
        activationFunnelResponse.safeParse(response({ weeks })).success
      ).toBe(false);
    }
  });
});
