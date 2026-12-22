// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OrganizationProvider,
  useOrganizationLoad,
} from "./current-organization";
import {
  LEGACY_ORGANIZATION_KEY,
  ORGANIZATIONS_CACHE_KEY,
  type Organization,
  PREFERRED_ORGANIZATION_KEY,
  readMediaThumbsFlag,
  writeMediaThumbsFlag,
  writeOrganizationsCache,
} from "./current-organization-model";
import { readSessionMarker } from "./session-marker";

const mocks = vi.hoisted(() => ({
  connectionListeners: new Set<() => void>(),
  listMine: vi.fn(),
  offlineEnabled: false,
  online: true,
  signingOut: false,
  unsubscribe: vi.fn(),
}));

vi.mock("./orpc", () => ({
  orpcClient: { organization: { listMine: () => mocks.listMine() } },
}));
vi.mock("../offline/runtime/enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return mocks.offlineEnabled;
  },
}));
vi.mock("./sign-out", () => ({
  isSigningOut: () => mocks.signingOut,
  markSigningOut: () => undefined,
}));
vi.mock("./browser-connection", () => ({
  browserConnection: {
    isOnline: () => mocks.online,
    subscribe: (listener: () => void) => {
      mocks.connectionListeners.add(listener);
      return () => {
        mocks.unsubscribe();
        mocks.connectionListeners.delete(listener);
      };
    },
  },
}));

const alpha: Organization = {
  id: "a0000000-0000-4000-8000-000000000001",
  name: "Alfa",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const beta: Organization = {
  id: "b0000000-0000-4000-8000-000000000002",
  name: "Beta",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const answer = (
  organizations: Organization[],
  extra: { billingSelfService?: boolean; mediaThumbs?: boolean } = {}
) => ({ organizations, ...extra });

const networkFailure = () => new TypeError("Failed to fetch");
const refusedSession = () => ({ code: "UNAUTHORIZED" });

function wrapper({ children }: { children: ReactNode }) {
  return createElement(OrganizationProvider, null, children);
}

function mount() {
  return renderHook(() => useOrganizationLoad(), { wrapper });
}

async function settled(result: ReturnType<typeof mount>["result"]) {
  await waitFor(() => expect(result.current.load.status).not.toBe("loading"));
}

async function reloadAndSettle(result: ReturnType<typeof mount>["result"]) {
  act(() => result.current.reload());
  await settled(result);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  mocks.connectionListeners.clear();
  mocks.listMine.mockReset();
  mocks.unsubscribe.mockReset();
  mocks.offlineEnabled = false;
  mocks.online = true;
  mocks.signingOut = false;
});

afterEach(() => {
  cleanup();
});

describe("OrganizationProvider: the read that opens the app", () => {
  it("says the first refusal came at open, and a later one did not", async () => {
    mocks.listMine.mockRejectedValueOnce(refusedSession());
    const { result } = mount();
    await settled(result);
    expect(result.current.load).toEqual({
      atOpen: true,
      status: "session_ended",
    });

    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    await reloadAndSettle(result);
    expect(result.current.load.status).toBe("ready");

    mocks.listMine.mockRejectedValueOnce(refusedSession());
    await reloadAndSettle(result);
    expect(result.current.load).toEqual({
      atOpen: false,
      status: "session_ended",
    });
  });

  it("is not at open after an answer was already shown", async () => {
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);

    mocks.listMine.mockRejectedValueOnce(refusedSession());
    await reloadAndSettle(result);
    expect(result.current.load).toMatchObject({ atOpen: false });
  });

  it("takes the remembered store when the server still lists it", async () => {
    localStorage.setItem(PREFERRED_ORGANIZATION_KEY, beta.id);
    mocks.listMine.mockResolvedValueOnce(answer([alpha, beta]));
    const { result } = mount();
    await settled(result);
    expect(result.current.load).toMatchObject({
      current: beta,
      status: "ready",
    });
  });

  it("drops the pre-session key as the app opens", async () => {
    localStorage.setItem(LEGACY_ORGANIZATION_KEY, "stale-id");
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(localStorage.getItem(LEGACY_ORGANIZATION_KEY)).toBeNull();
  });
});

describe("OrganizationProvider: the flags the server answers", () => {
  it("turns billing self-service on only when the server says true", async () => {
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(result.current.billingSelfService).toBe(false);

    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { billingSelfService: false })
    );
    await reloadAndSettle(result);
    expect(result.current.billingSelfService).toBe(false);

    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { billingSelfService: true })
    );
    await reloadAndSettle(result);
    expect(result.current.billingSelfService).toBe(true);
  });

  it("turns the thumbnails on only when the server says true", async () => {
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(result.current.mediaThumbs).toBe(false);

    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { mediaThumbs: true })
    );
    await reloadAndSettle(result);
    expect(result.current.mediaThumbs).toBe(true);
  });

  it("turns billing self-service off when a later read fails", async () => {
    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { billingSelfService: true })
    );
    const { result } = mount();
    await settled(result);
    expect(result.current.billingSelfService).toBe(true);

    mocks.listMine.mockRejectedValueOnce(networkFailure());
    await reloadAndSettle(result);
    expect(result.current.billingSelfService).toBe(false);
  });
});

describe("OrganizationProvider: the session marker", () => {
  it("marks the session as active once the list came", async () => {
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(readSessionMarker()).toBe("ativa");
  });

  it("leaves the marker alone while the person is signing out", async () => {
    mocks.signingOut = true;
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(readSessionMarker()).toBeNull();
  });
});

describe("OrganizationProvider: the copy kept for an offline start", () => {
  it("keeps the list and the thumbnails answer when the offline runtime is on", async () => {
    mocks.offlineEnabled = true;
    mocks.listMine.mockResolvedValueOnce(
      answer([alpha, beta], { mediaThumbs: true })
    );
    const { result } = mount();
    await settled(result);
    expect(
      JSON.parse(localStorage.getItem(ORGANIZATIONS_CACHE_KEY) ?? "null")
    ).toEqual([alpha, beta]);
    expect(readMediaThumbsFlag(localStorage)).toBe(true);
  });

  it("keeps the thumbnails answer as off when the server did not turn it on", async () => {
    mocks.offlineEnabled = true;
    writeMediaThumbsFlag(localStorage, true);
    mocks.listMine.mockResolvedValueOnce(answer([alpha]));
    const { result } = mount();
    await settled(result);
    expect(readMediaThumbsFlag(localStorage)).toBe(false);
  });

  it("keeps nothing with the offline runtime off", async () => {
    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { mediaThumbs: true })
    );
    const { result } = mount();
    await settled(result);
    expect(localStorage.getItem(ORGANIZATIONS_CACHE_KEY)).toBeNull();
    expect(readMediaThumbsFlag(localStorage)).toBe(false);
  });

  it("keeps nothing while the person is signing out", async () => {
    mocks.offlineEnabled = true;
    mocks.signingOut = true;
    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { mediaThumbs: true })
    );
    const { result } = mount();
    await settled(result);
    expect(localStorage.getItem(ORGANIZATIONS_CACHE_KEY)).toBeNull();
    expect(readMediaThumbsFlag(localStorage)).toBe(false);
  });

  it("opens from the copy, with the remembered store and the thumbnails answer, when the connection fails", async () => {
    mocks.offlineEnabled = true;
    writeOrganizationsCache(localStorage, [alpha, beta]);
    writeMediaThumbsFlag(localStorage, true);
    localStorage.setItem(PREFERRED_ORGANIZATION_KEY, beta.id);
    mocks.listMine.mockRejectedValueOnce(networkFailure());
    const { result } = mount();
    await settled(result);
    expect(result.current.load).toMatchObject({
      current: beta,
      status: "ready",
    });
    expect(result.current.mediaThumbs).toBe(true);
  });

  it("does not open from the copy with the offline runtime off", async () => {
    writeOrganizationsCache(localStorage, [alpha]);
    mocks.listMine.mockRejectedValueOnce(networkFailure());
    const { result } = mount();
    await settled(result);
    expect(result.current.load.status).toBe("error");
  });

  it("does not take the thumbnails answer of the copy when the list is not from it", async () => {
    mocks.offlineEnabled = true;
    writeMediaThumbsFlag(localStorage, true);
    mocks.listMine.mockRejectedValueOnce(refusedSession());
    const { result } = mount();
    await settled(result);
    expect(result.current.mediaThumbs).toBe(false);
  });
});

describe("OrganizationProvider: reading again when the connection is back", () => {
  async function openFromCopy() {
    mocks.offlineEnabled = true;
    writeOrganizationsCache(localStorage, [alpha]);
    mocks.listMine.mockRejectedValueOnce(networkFailure());
    const view = mount();
    await settled(view.result);
    return view;
  }

  it("reads the real list on the online event after opening from the copy", async () => {
    await openFromCopy();
    mocks.listMine.mockResolvedValue(answer([alpha, beta]));
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(mocks.listMine).toHaveBeenCalledTimes(2));
  });

  it("reads the real list when the connection is proven again", async () => {
    await openFromCopy();
    mocks.listMine.mockResolvedValue(answer([alpha, beta]));
    mocks.online = false;
    act(() => {
      for (const listener of mocks.connectionListeners) {
        listener();
      }
    });
    expect(mocks.listMine).toHaveBeenCalledTimes(1);
    mocks.online = true;
    act(() => {
      for (const listener of mocks.connectionListeners) {
        listener();
      }
    });
    await waitFor(() => expect(mocks.listMine).toHaveBeenCalledTimes(2));
  });

  it("does not read again on the online event after the real list came", async () => {
    mocks.listMine.mockResolvedValue(answer([alpha]));
    const { result } = mount();
    await settled(result);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(mocks.listMine).toHaveBeenCalledTimes(1);
  });

  it("stops listening when the provider leaves", async () => {
    const { unmount } = await openFromCopy();
    unmount();
    mocks.listMine.mockResolvedValue(answer([alpha]));
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(mocks.listMine).toHaveBeenCalledTimes(1);
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("OrganizationProvider: an answer that is no longer the latest", () => {
  it("ignores the answer of a read that a newer one replaced", async () => {
    let answerFirst: (value: ReturnType<typeof answer>) => void = () =>
      undefined;
    mocks.listMine.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerFirst = resolve;
        })
    );
    const { result } = mount();
    mocks.listMine.mockResolvedValueOnce(answer([beta]));
    act(() => result.current.reload());
    await settled(result);
    expect(result.current.load).toMatchObject({ current: beta });

    await act(async () => {
      answerFirst(answer([alpha]));
      await Promise.resolve();
    });
    expect(result.current.load).toMatchObject({ current: beta });
  });
});

describe("OrganizationProvider: a refused session", () => {
  const keptByTheSession: [string, "local" | "session", string][] = [
    ["the offline list of stores", "local", ORGANIZATIONS_CACHE_KEY],
    ["the closed stores", "local", "polaris.closedStores"],
    ["the payment profiles", "local", "polaris.offline.paymentProfiles.x"],
    ["the stock settings", "local", "polaris.offline.stockSettings.x"],
    ["the period summaries", "local", "polaris.offline.periodSummary.x"],
    ["the Início copy", "local", "polaris.offline.home.x"],
    ["the daily sales copy", "local", "polaris.offline.dailySales.x"],
    ["the sale drafts", "session", "polaris.sale.draft.v2:x"],
    ["the sale attempts", "session", "polaris.sale.attempt.v1:x"],
  ];
  const storageOf = (kind: "local" | "session") =>
    kind === "local" ? localStorage : sessionStorage;

  beforeEach(() => {
    for (const [, kind, key] of keptByTheSession) {
      storageOf(kind).setItem(key, "{}");
    }
  });

  it.each(keptByTheSession)("drops %s", async (_name, kind, key) => {
    mocks.listMine.mockRejectedValueOnce(refusedSession());
    const { result } = mount();
    await settled(result);
    expect(storageOf(kind).getItem(key)).toBeNull();
  });

  it.each(keptByTheSession)(
    "keeps %s on a connection failure",
    async (_name, kind, key) => {
      mocks.listMine.mockRejectedValueOnce(networkFailure());
      const { result } = mount();
      await settled(result);
      expect(storageOf(kind).getItem(key)).toBe("{}");
    }
  );

  it("turns the thumbnails off", async () => {
    mocks.listMine.mockResolvedValueOnce(
      answer([alpha], { mediaThumbs: true })
    );
    const { result } = mount();
    await settled(result);
    expect(result.current.mediaThumbs).toBe(true);

    mocks.listMine.mockRejectedValueOnce(refusedSession());
    await reloadAndSettle(result);
    expect(result.current.mediaThumbs).toBe(false);
  });
});

describe("OrganizationProvider: choosing another store", () => {
  const attempt = (unsettled: boolean) =>
    JSON.stringify({
      commandId: "c",
      occurredAt: "2026-10-13T12:00:00.000Z",
      recordedAt: "2026-10-13T12:00:00.000Z",
      signature: "s",
      unsettled,
    });

  it("remembers the store, shows it and forgets the carts of the others", async () => {
    sessionStorage.setItem(`polaris.sale.draft.v2:${alpha.id}`, "{}");
    sessionStorage.setItem(`polaris.sale.draft.v2:${beta.id}`, "{}");
    sessionStorage.setItem(
      `polaris.sale.attempt.v1:${alpha.id}`,
      attempt(false)
    );
    sessionStorage.setItem(
      `polaris.sale.attempt.v1:${beta.id}`,
      attempt(false)
    );
    mocks.listMine.mockResolvedValueOnce(answer([alpha, beta]));
    const { result } = mount();
    await settled(result);

    act(() => result.current.select(beta.id));

    expect(localStorage.getItem(PREFERRED_ORGANIZATION_KEY)).toBe(beta.id);
    expect(result.current.load).toMatchObject({ current: beta });
    expect(
      sessionStorage.getItem(`polaris.sale.draft.v2:${alpha.id}`)
    ).toBeNull();
    expect(sessionStorage.getItem(`polaris.sale.draft.v2:${beta.id}`)).toBe(
      "{}"
    );
    expect(
      sessionStorage.getItem(`polaris.sale.attempt.v1:${alpha.id}`)
    ).toBeNull();
  });

  it("keeps the attempt sent with no answer in the store left behind", async () => {
    sessionStorage.setItem(
      `polaris.sale.attempt.v1:${alpha.id}`,
      attempt(true)
    );
    mocks.listMine.mockResolvedValueOnce(answer([alpha, beta]));
    const { result } = mount();
    await settled(result);

    act(() => result.current.select(beta.id));

    expect(sessionStorage.getItem(`polaris.sale.attempt.v1:${alpha.id}`)).toBe(
      attempt(true)
    );
  });
});
