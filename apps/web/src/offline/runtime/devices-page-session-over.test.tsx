// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tabHref } from "../../app-shell/navigation-model";
import {
  readOrganizationsCache,
  writeOrganizationsCache,
} from "../../lib/current-organization-model";
import { signInPath } from "../../lib/sign-in-path";
import { SESSION_ENDED_PANEL } from "./devices-model";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));
const browser = vi.hoisted(() => ({ leaveTo: vi.fn(), pending: 0 }));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));
vi.mock("./leave-browser", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./leave-browser")>()),
  leaveTo: browser.leaveTo,
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    context: () => ({ deviceId: "0199c2d0-0000-7000-8000-000000000001" }),
    dropSessionCopy: () => Promise.resolve(),
    getSnapshot: () => ({
      counts: { pending: browser.pending, rejected: 0, sending: 0 },
    }),
  }),
  useRuntimeSnapshot: () => ({ online: true, phase: "ready", reason: null }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const NOW = Date.parse("2026-12-15T15:00:00.000Z");

const device = (id: string, label: string): DeviceReadModel => ({
  createdAt: "2026-10-01T12:00:00.000Z",
  id,
  label,
  lastSeenAt: "2026-10-13T10:00:00.000Z",
  revokedAt: null,
});

const CURRENT = device(
  "0199c2d0-0000-7000-8000-000000000001",
  "Este navegador"
);
const PHONE = device("0199c2d0-0000-7000-8000-000000000002", "Celular da Ana");
const STORE = {
  id: "0199c2d0-0000-7000-8000-00000000000a",
  name: "Loja do teste",
  role: "owner" as const,
  timezone: "America/Sao_Paulo",
};

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function press(name: string) {
  act(() => screen.getByRole("button", { name }).click());
  await pass(0);
}

/** The ended session lives in the module for the life of the page: each case opens a new one. */
async function openPage() {
  const { DevicesPage } = await import("./devices-page");
  render(<DevicesPage />);
  await pass(0);
}

async function revokeAndEndThisSession() {
  api.revoke.mockResolvedValue({
    endedCurrentSession: true,
    endedSessionCount: 1,
    revokedGrantIds: [],
  });
  await openPage();
  await press("Revogar o aparelho Celular da Ana");
  await press("Revogar aparelho");
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ now: NOW });
  window.localStorage.clear();
  api.list.mockReset();
  api.revoke.mockReset();
  api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
  browser.leaveTo.mockReset();
  browser.pending = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: a revogação encerra a sessão deste navegador", () => {
  it("sem nada na fila, não diz que há alterações guardadas", async () => {
    await revokeAndEndThisSession();

    expect(screen.getByText(SESSION_ENDED_PANEL.body)).toBeTruthy();
    expect(screen.queryByText(SESSION_ENDED_PANEL.keptWork)).toBeNull();
  });

  it("com trabalho na fila, diz que ele ficou guardado", async () => {
    browser.pending = 1;
    await revokeAndEndThisSession();

    expect(screen.getByText(SESSION_ENDED_PANEL.keptWork)).toBeTruthy();
  });

  it("Entrar de novo leva à entrada e volta para Aparelhos", async () => {
    await revokeAndEndThisSession();

    await press("Entrar de novo");

    expect(browser.leaveTo).toHaveBeenCalledTimes(1);
    expect(browser.leaveTo).toHaveBeenCalledWith(
      signInPath({
        reason: "sessao",
        returnTo: tabHref("account", "aparelhos"),
      })
    );
  });
});

describe("Aparelhos: a leitura da lista diz que a sessão acabou", () => {
  it("esquece as lojas guardadas neste navegador e a página inteira fica sabendo", async () => {
    writeOrganizationsCache(window.localStorage, [STORE]);
    expect(readOrganizationsCache(window.localStorage)).toEqual([STORE]);
    api.list.mockRejectedValue(new ORPCError("UNAUTHORIZED"));

    await openPage();

    const { isSessionOver } = await import("./session-ended");
    expect(isSessionOver()).toBe(true);
    expect(readOrganizationsCache(window.localStorage) ?? []).toEqual([]);
  });
});
