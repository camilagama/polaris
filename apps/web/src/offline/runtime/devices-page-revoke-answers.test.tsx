// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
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
const { revokeFailure } = await import("./devices-model");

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
const TABLET = device("0199c2d0-0000-7000-8000-000000000003", "Tablet da Ana");

const ASK_PHONE = { name: "Revogar o aparelho Celular da Ana" };
const ASK_TABLET = { name: "Revogar o aparelho Tablet da Ana" };
const CONFIRM = { name: "Revogar aparelho" };
const CONFIRM_AND_END = { name: /^Revogar e encerrar/ };
const END_OTHERS = { name: /Encerrar também/ };

const REVOKED = {
  endedCurrentSession: false,
  endedSessionCount: 0,
  revokedGrantIds: [] as string[],
};

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function press(name: { name: string | RegExp }) {
  act(() => screen.getByRole("button", name).click());
  await pass(0);
}

async function mount() {
  render(<DevicesPage />);
  await pass(0);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  api.list.mockReset();
  api.revoke.mockReset();
  api.list.mockResolvedValue({ devices: [CURRENT, PHONE, TABLET] });
  api.revoke.mockResolvedValue(REVOKED);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Aparelhos: o que a tela diz depois de Revogar", () => {
  it("conta as permissões canceladas e os acessos encerrados que o servidor informou", async () => {
    api.revoke.mockResolvedValue({
      ...REVOKED,
      endedSessionCount: 2,
      revokedGrantIds: ["0199c2d0-0000-7000-8000-000000000009"],
    });
    await mount();

    await press(ASK_PHONE);
    await press(CONFIRM);

    expect(
      screen.getByText(
        "Aparelho revogado. 1 permissão de uso sem conexão cancelada. 2 acessos encerrados."
      )
    ).toBeTruthy();
  });

  it("a resposta que não chegou é dita uma vez só, dentro da confirmação", async () => {
    const lost = new TypeError("Failed to fetch");
    const failure = revokeFailure(lost);
    const text = failure.kind === "message" ? failure.text : "";
    api.revoke.mockRejectedValue(lost);
    await mount();

    await press(ASK_PHONE);
    await press(CONFIRM);

    expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
    expect(screen.getAllByText(text)).toHaveLength(1);
  });

  it("a confirmação seguinte abre sem a marca de encerrar as outras sessões", async () => {
    await mount();
    await press(ASK_PHONE);
    act(() => screen.getByRole("checkbox", END_OTHERS).click());
    api.list.mockResolvedValue({ devices: [CURRENT, TABLET] });
    await press(CONFIRM_AND_END);
    expect(api.revoke).toHaveBeenLastCalledWith({
      deviceId: PHONE.id,
      endOtherSessions: true,
    });

    await press(ASK_TABLET);

    expect(
      screen.getByRole("checkbox", END_OTHERS).getAttribute("aria-checked")
    ).toBe("false");
    await press(CONFIRM);
    expect(api.revoke).toHaveBeenLastCalledWith({
      deviceId: TABLET.id,
      endOtherSessions: false,
    });
  });

  it("uma releitura atrasada não traz de volta o aparelho já revogado", async () => {
    let answerLate: (value: { devices: DeviceReadModel[] }) => void = () =>
      undefined;
    await mount();
    api.list
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerLate = resolve;
        })
      )
      .mockResolvedValue({ devices: [CURRENT] });

    await press(ASK_PHONE);
    await press(CONFIRM);
    await press(ASK_TABLET);
    await press(CONFIRM);
    expect(screen.queryByText("Tablet da Ana")).toBeNull();

    answerLate({ devices: [CURRENT, TABLET] });
    await pass(0);

    expect(screen.queryByText("Tablet da Ana")).toBeNull();
  });
});
