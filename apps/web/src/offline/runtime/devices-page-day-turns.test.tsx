// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: api.list, revoke: api.revoke } },
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      mayRetryRead: () => true,
    },
  };
});
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    context: () => ({ deviceId: "0199c2d0-0000-7000-8000-000000000001" }),
    getSnapshot: () => ({
      counts: { pending: 0, rejected: 0, sending: 0 },
    }),
  }),
  useRuntimeSnapshot: () => ({ online: true, phase: "ready", reason: null }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");

const EVENING = new Date(2026, 11, 15, 23, 58, 0);
const AFTER_MIDNIGHT = new Date(2026, 11, 16, 0, 1, 0);
const NEXT_MORNING = new Date(2026, 11, 16, 8, 30, 0);

const device = (
  id: string,
  label: string,
  lastSeenAt: Date
): DeviceReadModel => ({
  createdAt: "2026-10-01T12:00:00.000Z",
  id,
  label,
  lastSeenAt: lastSeenAt.toISOString(),
  revokedAt: null,
});

const CURRENT = device(
  "0199c2d0-0000-7000-8000-000000000001",
  "Este navegador",
  new Date(2026, 11, 15, 23, 57, 0)
);
const PHONE = device(
  "0199c2d0-0000-7000-8000-000000000002",
  "Celular da Ana",
  new Date(2026, 11, 15, 14, 5, 0)
);

const SEEN = /(hoje|ontem), \d{2}:\d{2}|há \d+ dias/;
const CLOCK = /\d{2}:\d{2}/;
const YESTERDAY = /^ontem, /;
const ASK_PHONE = { name: "Revogar o aparelho Celular da Ana" };
const CONFIRM_AND_END = { name: /^Revogar e encerrar/ };
const END_OTHERS = { name: /Encerrar também/ };

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function tap(button: HTMLElement) {
  act(() => {
    button.click();
  });
}

function focus(element: HTMLElement) {
  act(() => {
    element.focus();
  });
  expect(document.activeElement).toBe(element);
}

function phoneRow(): HTMLElement {
  const row = screen.getByText("Celular da Ana").closest("li");
  if (!row) {
    throw new Error("a linha do Celular da Ana não está na lista");
  }
  return row;
}

function seenText(): string {
  return SEEN.exec(phoneRow().textContent ?? "")?.[0] ?? "";
}

function shownTime(): string {
  return CLOCK.exec(seenText())?.[0] ?? "";
}

beforeEach(() => {
  vi.useFakeTimers({ now: EVENING });
  api.list.mockReset();
  api.revoke.mockReset();
  api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: o texto de 'Visto por último' acompanha a virada do dia", () => {
  it("a tela aberta que passa da meia-noite troca hoje por ontem, sem toque e sem nova leitura", async () => {
    render(<DevicesPage />);
    await pass(0);
    const time = shownTime();
    expect(seenText()).toBe(`hoje, ${time}`);

    await pass(AFTER_MIDNIGHT.getTime() - EVENING.getTime());

    expect(seenText()).toBe(`ontem, ${time}`);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("a aba que volta a ficar visível no dia seguinte mostra ontem na hora", async () => {
    render(<DevicesPage />);
    await pass(0);
    const time = shownTime();
    expect(seenText()).toBe(`hoje, ${time}`);

    vi.setSystemTime(NEXT_MORNING);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(seenText()).toBe(`ontem, ${time}`);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("com a confirmação de Revogar aberta, a virada do dia não a fecha, não move o foco e não desmarca a opção", async () => {
    render(<DevicesPage />);
    await pass(0);

    tap(screen.getByRole("button", ASK_PHONE));
    await pass(0);
    tap(screen.getByRole("checkbox", END_OTHERS));
    const confirm = screen.getByRole("button", CONFIRM_AND_END);
    focus(confirm);

    await pass(AFTER_MIDNIGHT.getTime() - EVENING.getTime());

    expect(seenText()).toMatch(YESTERDAY);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", CONFIRM_AND_END)).toBe(confirm);
    expect(document.activeElement).toBe(confirm);
    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("true");
    expect(api.revoke).not.toHaveBeenCalled();
  });
});
