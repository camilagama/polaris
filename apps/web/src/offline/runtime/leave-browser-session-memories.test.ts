import { afterEach, describe, expect, it, vi } from "vitest";
import {
  rememberedFirstSteps,
  rememberFirstSteps,
} from "../../app-shell/first-steps";
import { createSessionLookup } from "../../lib/session-lookup";
import {
  armHistoryReturn,
  readHistoryReturn,
  rememberHistoryReturn,
} from "../../sales/history-return";
import {
  type PlanNoticeRead,
  rememberedPlanNotice,
  rememberPlanNotice,
} from "../../subscription/plan-notice";
import { clearSessionCaches, forgetSessionCaches } from "./leave-browser";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = 1_000_000;

function tabWindow() {
  const device = new Map<string, string>();
  const tab = new Map<string, string>();
  const storage = (stored: Map<string, string>) => ({
    getItem: (key: string) => stored.get(key) ?? null,
    key: (index: number) => [...stored.keys()][index] ?? null,
    get length() {
      return stored.size;
    },
    removeItem: (key: string) => stored.delete(key),
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal("window", {
    localStorage: storage(device),
    location: { assign: vi.fn() },
    sessionStorage: storage(tab),
  });
}

const plan = {
  accessEndsAt: null,
  limits: { variants: null },
  nextCharge: null,
  state: "active",
  usage: { variants: 0 },
} as unknown as PlanNoticeRead;

const signedIn = () =>
  Promise.resolve(
    new Response(JSON.stringify({ user: { email: "a@b.c", id: "u1" } }), {
      status: 200,
    })
  );

describe("what the session leaves in the tab goes when it ends", () => {
  afterEach(() => {
    clearSessionCaches();
    vi.unstubAllGlobals();
  });

  it("the answer remembered by a session lookup is dropped: the next read asks the server", async () => {
    tabWindow();
    const load = vi.fn(signedIn);
    const lookup = createSessionLookup({ fetch: load, now: () => NOW });

    await lookup.read();
    await lookup.read();
    expect(load).toHaveBeenCalledTimes(1);

    clearSessionCaches();
    await lookup.read();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("the plan read by the notice is forgotten, so the next person does not see it", () => {
    tabWindow();
    rememberPlanNotice(ORG, plan, NOW);
    expect(rememberedPlanNotice(ORG)).not.toBeNull();

    clearSessionCaches();
    expect(rememberedPlanNotice(ORG)).toBeNull();
  });

  it("the first steps of the menu are forgotten with the session", () => {
    tabWindow();
    rememberFirstSteps(ORG, { firstProductId: "product-1" });
    expect(rememberedFirstSteps(ORG)).toBe(2);

    clearSessionCaches();
    expect(rememberedFirstSteps(ORG)).toBeNull();
  });

  it("the way back to the Histórico, with the customer's name in the filters, is forgotten with the session", () => {
    tabWindow();
    const tab = window.sessionStorage;
    rememberHistoryReturn(tab, ORG, "sale-1", {
      filters: {
        customer: "Ana",
        from: "",
        query: "",
        status: "",
        to: "",
      },
      scrollY: 120,
    });
    armHistoryReturn(tab, "sale-1");
    expect(readHistoryReturn(tab, ORG)?.filters.customer).toBe("Ana");

    forgetSessionCaches();
    expect(readHistoryReturn(tab, ORG)).toBeNull();
  });
});
