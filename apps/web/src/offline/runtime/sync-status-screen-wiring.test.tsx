// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { OfflineRuntime, RuntimeSnapshot } from "./offline-runtime";
import { RuntimeContext } from "./runtime-context";
import { SyncStatus, SyncStatusMenuLine } from "./sync-status";

const offline: RuntimeSnapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: null,
  legalAcceptanceRequired: false,
  online: false,
  organizationClosed: false,
  phase: "ready",
  reason: null,
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

const runtime = {
  getSnapshot: () => offline,
  subscribe: () => () => undefined,
} as unknown as OfflineRuntime;

const NEEDS_INTERNET = "Sem conexão · esta tela precisa de conexão";

const onPage = (children: ReactNode) =>
  render(
    <RuntimeContext.Provider value={runtime}>
      {children}
    </RuntimeContext.Provider>
  ).container;

afterEach(cleanup);

describe("sem conexão numa tela que só funciona com conexão", () => {
  it("o selo do cabeçalho avisa que a tela precisa de conexão", () => {
    const container = onPage(<SyncStatus onlineOnly />);

    expect(container.querySelector(".sr-only")?.textContent).toBe(
      NEEDS_INTERNET
    );
  });

  it("a primeira linha de Mais avisa o mesmo", () => {
    const container = onPage(<SyncStatusMenuLine onlineOnly />);

    expect(container.querySelector(".sync-status-menu-line")?.textContent).toBe(
      NEEDS_INTERNET
    );
  });
});
