import { describe, expect, it } from "vitest";

import {
  ACTIVATION_FUNNEL_NOT_COUNTED,
  activationFunnelResponse,
  rawActivationFunnel,
} from "./admin-activation-funnel";

const week = { inProgress: false, week: "2026-W45", weekStart: "2026-11-02" };
const rawShown = { state: "shown", value: 5 };
const shown = { reason: null, value: 5 };
const share = { reason: null, value: 50 };

const rawFunnel = (over: Record<string, unknown> = {}) => ({
  activeStores: [{ ...week, stores: rawShown }],
  cohorts: [],
  generatedAt: "2026-11-09T12:00:00.000Z",
  internalStoresExcluded: 0,
  k: 5,
  signups: [],
  timezone: "America/Sao_Paulo",
  weeks: 1,
  ...over,
});

const response = (over: Record<string, unknown> = {}) => ({
  activeStores: [{ ...week, stores: shown }],
  cohorts: [],
  internalStoresExcluded: 0,
  minimumStores: 5,
  notCounted: ACTIVATION_FUNNEL_NOT_COUNTED,
  signups: [],
  timezone: "America/Sao_Paulo",
  updatedAt: "2026-11-09T12:00:00.000Z",
  weeks: 1,
  ...over,
});

const signup = (percentWithStore: unknown) => ({
  ...week,
  accounts: shown,
  percentWithStore,
  withStore: shown,
});

const parsesRaw = (over: Record<string, unknown>) =>
  rawActivationFunnel.safeParse(rawFunnel(over)).success;

const parsesResponse = (over: Record<string, unknown>) =>
  activationFunnelResponse.safeParse(response(over)).success;

const parsesWeek = (change: Record<string, unknown>) => [
  parsesRaw({ activeStores: [{ ...week, stores: rawShown, ...change }] }),
  parsesResponse({ activeStores: [{ ...week, stores: shown, ...change }] }),
];

describe("the values of the activation funnel", () => {
  it("takes the base case of each shape", () => {
    expect(parsesWeek({})).toEqual([true, true]);
    expect(parsesResponse({ signups: [signup(share)] })).toBe(true);
  });

  it("refuses a negative count of internal stores", () => {
    expect(parsesRaw({ internalStoresExcluded: -1 })).toBe(false);
    expect(parsesResponse({ internalStoresExcluded: -1 })).toBe(false);
  });

  it("refuses a fraction of a store", () => {
    expect(
      parsesRaw({
        activeStores: [{ ...week, stores: { state: "shown", value: 5.5 } }],
      })
    ).toBe(false);
    expect(
      parsesResponse({
        activeStores: [{ ...week, stores: { reason: null, value: 5.5 } }],
      })
    ).toBe(false);
  });

  it.each(["x2026-W45", "2026-W450"])("refuses the week label %s", (label) => {
    expect(parsesWeek({ week: label })).toEqual([false, false]);
  });

  it.each(["02/11/2026", "2026-11-31"])(
    "refuses the week start %s",
    (weekStart) => {
      expect(parsesWeek({ weekStart })).toEqual([false, false]);
    }
  );

  it("takes a share under 1%, as 5 stores out of 1000", () => {
    expect(
      parsesResponse({ signups: [signup({ reason: null, value: 0.5 })] })
    ).toBe(true);
  });
});

describe("the database answer, closed", () => {
  it("refuses a key more in a shown cell", () => {
    expect(
      parsesRaw({
        activeStores: [{ ...week, stores: { ...rawShown, exact: 7 } }],
      })
    ).toBe(false);
  });

  it("refuses a week more in the retention of a cohort", () => {
    const cohort = {
      ...week,
      activatedIn7Days: rawShown,
      retention: { week2: rawShown, week3: rawShown, week5: rawShown },
      stores: rawShown,
      timeToFirstSale: {
        after7Days: rawShown,
        upTo1Day: rawShown,
        upTo1Hour: rawShown,
        upTo7Days: rawShown,
        upTo10Minutes: rawShown,
      },
      withFirstProduct: rawShown,
      withFirstSale: rawShown,
      withoutSale: rawShown,
    };

    expect(parsesRaw({ cohorts: [cohort] })).toBe(true);
    expect(
      parsesRaw({
        cohorts: [
          {
            ...cohort,
            retention: { ...cohort.retention, week4: rawShown },
          },
        ],
      })
    ).toBe(false);
  });
});
