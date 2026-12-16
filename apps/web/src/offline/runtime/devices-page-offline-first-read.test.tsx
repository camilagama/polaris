// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  online: { value: true },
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
    context: () => ({ deviceId: CURRENT.id }),
    getSnapshot: () => ({
      counts: { pending: 0, rejected: 0, sending: 0 },
    }),
  }),
  useRuntimeSnapshot: () => ({
    online: api.online.value,
    phase: "ready",
    reason: null,
  }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");
const { devicesLoadError, OFFLINE_TEXT } = await import("./devices-model");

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

const PASSING = new ORPCError("SERVICE_UNAVAILABLE");
const LOAD_ERROR = devicesLoadError(PASSING);

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function failAllReads() {
  await pass(0);
  await pass(2000);
  await pass(5000);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  api.online.value = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: a primeira leitura falha sem conexão", () => {
  it("diz Sem conexão, esconde o aviso de erro e relê sozinho quando a conexão volta", async () => {
    api.online.value = false;
    api.list.mockRejectedValue(PASSING);

    const view = render(<DevicesPage />);
    await failAllReads();

    expect(api.list).toHaveBeenCalledTimes(3);
    expect(screen.getByText(OFFLINE_TEXT)).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();

    api.list.mockReset();
    api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });
    api.online.value = true;
    view.rerender(<DevicesPage />);
    await pass(0);

    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
  });

  it("controle: se a primeira leitura deu certo, a volta da conexão não lê de novo", async () => {
    api.list.mockResolvedValue({ devices: [CURRENT, PHONE] });

    const view = render(<DevicesPage />);
    await pass(0);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);

    api.online.value = false;
    view.rerender(<DevicesPage />);
    await pass(0);
    expect(screen.getByText(OFFLINE_TEXT)).toBeTruthy();

    api.online.value = true;
    view.rerender(<DevicesPage />);
    await pass(20_000);

    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });
});
