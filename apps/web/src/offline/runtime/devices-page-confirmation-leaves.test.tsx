// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));
const runtimeState = vi.hoisted(() => ({ online: true }));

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
  useRuntimeSnapshot: () => ({
    online: runtimeState.online,
    phase: "ready",
    reason: null,
  }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");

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

const NO_ANSWER = new TypeError("Failed to fetch");
const UNREAD = new Error("leitura falhou");

function deferred<T>() {
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((_done, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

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

async function confirmNow() {
  const confirm = screen.getByRole("button", CONFIRM);
  focus(confirm);
  tap(confirm);
  await pass(0);
}

async function openAndConfirm() {
  tap(screen.getByRole("button", ASK_PHONE));
  await pass(0);
  await confirmNow();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  runtimeState.online = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: o aparelho que some numa leitura e volta ativo na seguinte", () => {
  it("a confirmação que ficou aberta não reabre sozinha", async () => {
    const second = deferred<never>();
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockRejectedValueOnce(UNREAD)
      .mockResolvedValueOnce({ devices: [CURRENT] })
      .mockResolvedValue({ devices: [CURRENT, PHONE] });
    api.revoke
      .mockRejectedValueOnce(NO_ANSWER)
      .mockReturnValueOnce(second.promise);
    const view = render(<DevicesPage />);
    await pass(0);

    await openAndConfirm();
    expect(screen.getByRole("dialog")).toBeTruthy();
    await confirmNow();
    expect(api.revoke).toHaveBeenCalledTimes(2);

    runtimeState.online = false;
    view.rerender(<DevicesPage />);
    runtimeState.online = true;
    view.rerender(<DevicesPage />);
    await pass(0);
    expect(screen.queryByText("Celular da Ana")).toBeNull();

    second.reject(NO_ANSWER);
    await pass(0);

    expect(screen.getByText("Celular da Ana")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", CONFIRM)).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(4);
  });
});
