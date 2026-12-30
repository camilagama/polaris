// @vitest-environment happy-dom
import { cleanup, configure, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "../../dashboard/dashboard-page";
import { OfflineRuntimeProvider } from "./runtime-provider";
import { SentFromQueueWatch } from "./sent-from-queue-watch";
import {
  NOW,
  ORG_A,
  periodSummaryOf,
  queueOf,
  resetDevice,
  saleCommand,
  send,
} from "./sent-queue-test-support";

const copy = vi.hoisted(() => ({ asked: vi.fn() }));

// the chunk of the Início's copy does not arrive
vi.mock("../../home/previous-window-copy", () => {
  copy.asked();
  throw new Error("chunk_not_loaded");
});
vi.mock("../../lib/browser-connection", async () => {
  const support = await import("./sent-queue-test-support");
  return support.connectionModule;
});
vi.mock("./offline-runtime", async () => {
  const support = await import("./sent-queue-test-support");
  return support.runtimeModule;
});
vi.mock("./enabled", () => ({ OFFLINE_RUNTIME_ENABLED: true }));
vi.mock("./sync-leader", () => ({
  holdSyncLeadership: () => ({ isLeader: () => true, stop: () => undefined }),
}));
vi.mock("./sync-scheduler", () => ({
  startSyncScheduler: () => ({
    refresh: () => undefined,
    stop: () => undefined,
    syncNow: () => Promise.resolve(),
  }),
}));
vi.mock("../../pwa/runtime", () => ({ getUpdateStore: () => null }));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    report: {
      dailySales: () => new Promise(() => undefined),
      periodSummary: (input: { from: string; to: string }) =>
        Promise.resolve(periodSummaryOf(input)),
    },
  },
}));
vi.mock("../../lib/current-organization", () => {
  const organization = {
    id: "0199c2d0-0000-7000-8000-00000000a001",
    role: "owner",
    timezone: "America/Sao_Paulo",
  };
  const load = { current: organization, status: "ready" };
  const reload = () => undefined;
  return {
    useCurrentOrganization: () => ({
      organization,
      organizationId: organization.id,
    }),
    useOrganizationLoad: () => ({ load, reload }),
  };
});
vi.mock("../../dashboard/use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));

// drawing the whole screen on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const screenText = () =>
  (document.body.textContent ?? "").replaceAll("\u00A0", " ");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  resetDevice();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o envio quando a cópia do Início não carrega", () => {
  it("o Resultado é avisado mesmo assim e passa a contar a venda", async () => {
    await queueOf(ORG_A).enqueue(await saleCommand());
    render(
      <OfflineRuntimeProvider>
        <SentFromQueueWatch />
        <DashboardPage />
      </OfflineRuntimeProvider>
    );
    // the figures, not the title: the skeleton has the title too
    await waitFor(() => expect(screenText()).toContain("R$ 0,00"));
    expect(screenText()).not.toContain("R$ 10,00");

    await send();

    await waitFor(() => expect(screenText()).toContain("R$ 10,00"));
    expect(copy.asked).toHaveBeenCalled();
  });
});
