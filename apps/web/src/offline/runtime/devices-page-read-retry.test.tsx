// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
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
    context: () => ({ deviceId: CURRENT.id }),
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
const { devicesLoadError, LOADING_TEXT } = await import("./devices-model");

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
const REFUSAL = new ORPCError("FORBIDDEN");
const UNREAD = new Error("leitura falhou");
const REVOKED = {
  endedCurrentSession: false,
  endedSessionCount: 1,
  revokedGrantIds: [],
};
const RETRY = { name: "Tentar novamente" };

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: a lista é lida de novo depois de uma falha passageira", () => {
  it("mostra a lista na segunda resposta, sem erro", async () => {
    api.list
      .mockRejectedValueOnce(PASSING)
      .mockResolvedValue({ devices: [CURRENT, PHONE] });

    render(<DevicesPage />);
    await pass(0);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(devicesLoadError(PASSING))).toBeNull();

    await pass(2000);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(screen.queryByText(devicesLoadError(PASSING))).toBeNull();
  });

  it("três falhas seguidas mostram o erro de hoje depois de exatamente três chamadas", async () => {
    api.list.mockRejectedValue(PASSING);

    render(<DevicesPage />);
    await pass(0);
    await pass(2000);
    await pass(5000);

    expect(api.list).toHaveBeenCalledTimes(3);
    expect(screen.getByText(devicesLoadError(PASSING))).toBeTruthy();
    await pass(20_000);
    expect(api.list).toHaveBeenCalledTimes(3);
  });

  it("uma recusa é uma chamada só e o erro na hora", async () => {
    api.list.mockRejectedValue(REFUSAL);

    render(<DevicesPage />);
    await pass(0);

    expect(api.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText(devicesLoadError(REFUSAL))).toBeTruthy();
    await pass(20_000);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("sair da tela durante a espera não faz chamada a mais", async () => {
    api.list.mockRejectedValue(PASSING);

    const view = render(<DevicesPage />);
    await pass(0);
    expect(api.list).toHaveBeenCalledTimes(1);

    view.unmount();
    await pass(20_000);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("o toque em Tentar novamente tira o erro e mostra o carregando na hora", async () => {
    api.list.mockRejectedValue(REFUSAL);
    render(<DevicesPage />);
    await pass(0);
    expect(screen.getByText(devicesLoadError(REFUSAL))).toBeTruthy();

    api.list.mockReturnValue(new Promise(() => undefined));
    act(() => {
      screen.getByRole("button", RETRY).click();
    });

    expect(screen.queryByText(devicesLoadError(REFUSAL))).toBeNull();
    expect(screen.getByText(LOADING_TEXT)).toBeTruthy();
  });

  it("o toque em Tentar novamente com a lista antiga na tela tira o erro e mostra o carregando", async () => {
    api.list
      .mockResolvedValueOnce({ devices: [CURRENT, PHONE] })
      .mockRejectedValue(UNREAD);
    api.revoke.mockResolvedValue(REVOKED);
    render(<DevicesPage />);
    await pass(0);
    act(() => {
      screen
        .getByRole("button", { name: "Revogar o aparelho Celular da Ana" })
        .click();
    });
    act(() => {
      screen.getByRole("button", { name: "Revogar aparelho" }).click();
    });
    await pass(1000);
    expect(screen.getByText(devicesLoadError(UNREAD))).toBeTruthy();

    api.list.mockReturnValue(new Promise(() => undefined));
    act(() => {
      screen.getByRole("button", RETRY).click();
    });

    expect(screen.queryByText(devicesLoadError(UNREAD))).toBeNull();
    expect(screen.getByText(LOADING_TEXT)).toBeTruthy();
  });

  it("a releitura depois de encerrar um aparelho mantém a lista na tela", async () => {
    api.list.mockResolvedValueOnce({ devices: [CURRENT, PHONE] });
    api.revoke.mockResolvedValue(REVOKED);
    render(<DevicesPage />);
    await pass(0);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);

    api.list.mockReturnValue(new Promise(() => undefined));
    act(() => {
      screen
        .getByRole("button", { name: "Revogar o aparelho Celular da Ana" })
        .click();
    });
    act(() => {
      screen.getByRole("button", { name: "Revogar aparelho" }).click();
    });
    await pass(0);

    expect(api.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(LOADING_TEXT)).toBeNull();
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
  });
});
