// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ legalStatus: vi.fn() }));

vi.mock("../../lib/orpc", () => ({ orpcClient: { account: rpc } }));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../../offline/runtime/logout-control", () => ({
  SignedInAs: () => null,
}));
vi.mock("../../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

import type { PendingLegalDocument } from "./acceptance-model";
import { AcceptancePage } from "./acceptance-page";

const FIRST_WAIT_MS = 1500;
const LAST_WAIT_MS = 4000;
const LOAD_FAILED = "Não foi possível carregar os termos. Tente novamente.";
const PENDING: { pending: PendingLegalDocument[] } = {
  pending: [
    {
      changes: null,
      document: "terms",
      effectiveFrom: "2026-11-01",
      version: 1,
    },
    {
      changes: null,
      document: "privacy",
      effectiveFrom: "2026-11-01",
      version: 1,
    },
  ],
};

const busy = () => ({ code: "SERVICE_UNAVAILABLE", status: 503 });

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  assign = vi.fn();
  vi.stubGlobal("location", {
    assign,
    pathname: "/aceite",
    replace: vi.fn(),
    search: "",
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rpc.legalStatus.mockReset();
});

describe("a leitura do aceite dos termos", () => {
  it("tenta de novo uma falha passageira: a caixa aparece e nenhum erro aparece", async () => {
    rpc.legalStatus
      .mockRejectedValueOnce(busy())
      .mockResolvedValueOnce(PENDING);
    render(<AcceptancePage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    });

    expect(rpc.legalStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getAllByText("Versão 1. Em vigor desde: 01/11/2026.")
    ).toHaveLength(2);
  });

  it("depois de três falhas mostra o erro de sempre, com exatamente três chamadas", async () => {
    rpc.legalStatus.mockRejectedValue(busy());
    render(<AcceptancePage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS + LAST_WAIT_MS);
    });

    expect(screen.getByRole("alert").textContent).toBe(LOAD_FAILED);
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(rpc.legalStatus).toHaveBeenCalledTimes(3);
  });

  it("UNAUTHORIZED não repete: uma chamada e vai para a entrada", async () => {
    rpc.legalStatus.mockRejectedValue({ code: "UNAUTHORIZED", status: 401 });
    render(<AcceptancePage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS + LAST_WAIT_MS);
    });

    expect(rpc.legalStatus).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(String(assign.mock.calls[0]?.[0])).toContain("/entrar");
  });

  it("sair da tela durante a espera não faz chamada a mais", async () => {
    rpc.legalStatus.mockRejectedValue(busy());
    const { unmount } = render(<AcceptancePage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(rpc.legalStatus).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS + LAST_WAIT_MS);
    });

    expect(rpc.legalStatus).toHaveBeenCalledTimes(1);
  });
});
