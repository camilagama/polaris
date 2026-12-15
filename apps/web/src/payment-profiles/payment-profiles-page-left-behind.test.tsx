// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: vi.fn(),
      create: vi.fn(),
      list: server.list,
      restore: vi.fn(),
      update: vi.fn(),
    },
  },
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const NOW = new Date("2026-12-15T12:00:00.000Z");
const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const TRANSIENT = { code: "SERVICE_UNAVAILABLE" };
const LOAD_ERROR = /Não foi possível carregar as formas de receber/;
const BEYOND_THE_FIRST_WAIT_MS = 2000;

const maquininha: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "0199c2d0-0000-7000-8000-00000000a001",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};

/** A call that only ends when its signal aborts, as a real request does. */
function hangsUntilAborted(
  _input: unknown,
  options?: { signal?: AbortSignal }
) {
  return new Promise<never>((_resolve, reject) => {
    options?.signal?.addEventListener("abort", () =>
      reject(options.signal?.reason)
    );
  });
}

/** The signal each call of the list received, in order. */
function signalsOfCalls(): (AbortSignal | undefined)[] {
  return server.list.mock.calls.map(
    (call) => (call[1] as { signal?: AbortSignal } | undefined)?.signal
  );
}

describe("Formas de receber, a leitura que a tela já não quer", () => {
  beforeEach(() => {
    server.list.mockReset();
    vi.useFakeTimers({
      now: NOW,
      toFake: ["Date", "setInterval", "setTimeout"],
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("sair da tela durante a espera da 2ª tentativa não lê de novo", async () => {
    server.list.mockRejectedValue(TRANSIENT);
    const { unmount } = render(<PaymentProfilesPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(server.list).toHaveBeenCalledTimes(1);

    unmount();
    await act(() => vi.advanceTimersByTimeAsync(BEYOND_THE_FIRST_WAIT_MS));

    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("sair da tela com a leitura em curso cancela o sinal dela, sem erro na tela", async () => {
    server.list.mockImplementation(hangsUntilAborted);
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { unmount } = render(<PaymentProfilesPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const [signal] = signalsOfCalls();
    expect(signal?.aborted).toBe(false);

    unmount();
    await act(() => vi.advanceTimersByTimeAsync(500));

    expect(signal?.aborted).toBe(true);
    expect(logged).not.toHaveBeenCalled();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("sem sair, a 2ª tentativa responde e a tela mostra a lista", async () => {
    server.list
      .mockRejectedValueOnce(TRANSIENT)
      .mockResolvedValue({ profiles: [maquininha] });
    render(<PaymentProfilesPage />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(server.list).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(BEYOND_THE_FIRST_WAIT_MS));

    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Maquininha")).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    const [first, second] = signalsOfCalls();
    expect(first).toBe(second);
    expect(first?.aborted).toBe(false);
  });
});
