// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));
const env = vi.hoisted(() => ({ online: true }));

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
    online: env.online,
    phase: "ready",
    reason: null,
  }),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");
const { devicesLoadError } = await import("./devices-model");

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
const BOTH = { devices: [CURRENT, PHONE] };

const REFUSAL = new ORPCError("FORBIDDEN");
const RETRY = { name: "Tentar novamente" };
const TITLE = { level: 1, name: /^Aparelhos/ };

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function focusRetry() {
  const button = screen.getByRole("button", RETRY);
  act(() => {
    button.focus();
  });
  expect(document.activeElement).toBe(button);
  return button;
}

function tap(button: HTMLElement) {
  act(() => {
    button.click();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  env.online = true;
});

afterEach(() => {
  cleanup();
  for (const stray of document.querySelectorAll(
    "[data-testid=outro-controle]"
  )) {
    stray.remove();
  }
  vi.useRealTimers();
});

describe("Aparelhos: Tentar novamente não deixa o foco cair no corpo da página", () => {
  it("o foco vai ao título no toque e continua nele quando a lista chega", async () => {
    api.list.mockRejectedValueOnce(REFUSAL);
    render(<DevicesPage />);
    await pass(0);
    expect(screen.getByText(devicesLoadError(REFUSAL))).toBeTruthy();

    api.list.mockResolvedValue(BOTH);
    tap(focusRetry());
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));

    await pass(0);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("se a leitura falha de novo, o aviso volta com o botão funcionando e o foco não cai no corpo", async () => {
    api.list.mockRejectedValue(REFUSAL);
    render(<DevicesPage />);
    await pass(0);

    tap(focusRetry());
    await pass(0);

    expect(screen.getByText(devicesLoadError(REFUSAL))).toBeTruthy();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));

    api.list.mockResolvedValue(BOTH);
    tap(focusRetry());
    await pass(0);
    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("quem já foi a outro controle fica onde está", async () => {
    api.list.mockRejectedValueOnce(REFUSAL);
    render(<DevicesPage />);
    await pass(0);
    const retry = focusRetry();
    const other = document.createElement("input");
    other.dataset.testid = "outro-controle";
    document.body.append(other);
    act(() => {
      other.focus();
    });

    api.list.mockResolvedValue(BOTH);
    tap(retry);
    await pass(0);

    expect(document.activeElement).toBe(other);
  });

  it("abrir a tela e a releitura na volta da conexão não levam o foco ao título", async () => {
    env.online = false;
    api.list.mockRejectedValueOnce(REFUSAL);
    const view = render(<DevicesPage />);
    await pass(0);
    expect(document.activeElement).toBe(document.body);

    api.list.mockResolvedValue(BOTH);
    env.online = true;
    view.rerender(<DevicesPage />);
    await pass(0);

    expect(screen.getAllByText("Celular da Ana").length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(document.body);
  });

  it("depois de desconectar um aparelho o foco vai ao título, como antes", async () => {
    api.list.mockResolvedValue(BOTH);
    api.revoke.mockResolvedValue({
      endedCurrentSession: false,
      endedSessionCount: 1,
      revokedGrantIds: [],
    });
    render(<DevicesPage />);
    await pass(0);
    tap(
      screen.getByRole("button", { name: "Revogar o aparelho Celular da Ana" })
    );
    tap(screen.getByRole("button", { name: "Revogar aparelho" }));
    await pass(0);

    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });
});
