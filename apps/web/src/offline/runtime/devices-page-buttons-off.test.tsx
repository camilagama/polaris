// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));
const browser = vi.hoisted(() => ({
  deviceId: null as string | null,
  online: true,
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    context: () =>
      browser.deviceId === null ? null : { deviceId: browser.deviceId },
    getSnapshot: () => ({
      counts: { pending: 0, rejected: 0, sending: 0 },
    }),
  }),
  useRuntimeSnapshot: () => ({
    online: browser.online,
    phase: "ready",
    reason: null,
  }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");
const {
  OFFLINE_TEXT,
  RECOGNIZING_PATIENCE_MS,
  RECOGNIZING_SLOW_TEXT,
  RECOGNIZING_TEXT,
  SESSION_GONE_LIST_TEXT,
} = await import("./devices-model");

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

const ASK_PHONE = { name: "Revogar o aparelho Celular da Ana" };
const CONFIRM = { name: "Revogar aparelho" };
const ANY_ASK = /^Revogar o aparelho /;

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount() {
  const view = render(<DevicesPage />);
  await pass(0);
  return () => view.rerender(<DevicesPage />);
}

const askPhone = () => screen.getByRole("button", ASK_PHONE);

/** The sentence a screen reader reads with the button that is off. */
const reasonOf = (button: HTMLElement) =>
  document.getElementById(button.getAttribute("aria-describedby") ?? "")
    ?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
  browser.deviceId = CURRENT.id;
  browser.online = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: quando Revogar fica desligado", () => {
  it("com conexão e o aparelho reconhecido o botão abre a confirmação", async () => {
    await mount();
    expect(askPhone().getAttribute("aria-disabled")).toBeNull();

    act(() => askPhone().click());

    expect(screen.getByRole("button", CONFIRM)).toBeTruthy();
  });

  it("sem saber qual linha é este navegador, nenhuma linha oferece a revogação", async () => {
    browser.deviceId = null;
    await mount();

    const buttons = screen.getAllByRole("button", {
      name: ANY_ASK,
    });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
    }
    act(() => askPhone().click());
    expect(screen.queryByRole("button", CONFIRM)).toBeNull();
  });

  it("sem conexão o botão desligado diz o motivo", async () => {
    browser.online = false;
    await mount();

    expect(askPhone().getAttribute("aria-disabled")).toBe("true");
    expect(reasonOf(askPhone())).toContain(OFFLINE_TEXT);
  });

  it("com a sessão encerrada o botão fica desligado e diz o motivo", async () => {
    api.revoke.mockRejectedValue(new ORPCError("UNAUTHORIZED"));
    await mount();
    act(() => askPhone().click());
    act(() => screen.getByRole("button", CONFIRM).click());
    await pass(0);

    expect(askPhone().getAttribute("aria-disabled")).toBe("true");
    expect(reasonOf(askPhone())).toBe(SESSION_GONE_LIST_TEXT);
  });
});

describe("Aparelhos: a espera para reconhecer este navegador", () => {
  it("recomeça quando a conexão volta, em vez de repetir o aviso de demora", async () => {
    browser.deviceId = null;
    const rerender = await mount();
    expect(screen.getByText(RECOGNIZING_TEXT)).toBeTruthy();
    await pass(RECOGNIZING_PATIENCE_MS);
    expect(screen.getByText(RECOGNIZING_SLOW_TEXT)).toBeTruthy();

    browser.online = false;
    rerender();
    await pass(0);
    browser.online = true;
    rerender();
    await pass(0);

    expect(screen.getByText(RECOGNIZING_TEXT)).toBeTruthy();
    expect(screen.queryByText(RECOGNIZING_SLOW_TEXT)).toBeNull();
  });
});
