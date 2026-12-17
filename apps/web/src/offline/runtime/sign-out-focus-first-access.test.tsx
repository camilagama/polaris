// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import { signOutFailedMessage } from "./logout-dependencies";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  leave: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../../app-shell/signed-in-email", () => ({
  useSignedInEmail: () => "ana@exemplo.com",
}));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: { fetch: mocks.fetch },
}));
vi.mock("./leave-browser", () => ({ leaveAfterSignOut: mocks.leave }));
vi.mock("./runtime-context", () => ({ useOfflineRuntime: () => null }));

const { SignedInAs } = await import("./logout-control");

const FAILED = signOutFailedMessage(true);

async function click(target: HTMLElement) {
  act(() => {
    target.focus();
  });
  await settleLateRead(() => target.click());
}

beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.leave.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Sair no primeiro acesso, sem o runtime offline", () => {
  it("sem o modo do primeiro acesso a linha não existe", () => {
    render(<SignedInAs />);
    expect(screen.queryByRole("button", { name: "Sair" })).toBeNull();
  });

  it("uma falha ao sair leva o foco à mensagem, e Sair volta a ficar disponível", async () => {
    mocks.fetch.mockResolvedValueOnce({ ok: false });
    render(<SignedInAs endsWithoutRuntime />);
    const leave = screen.getByRole("button", { name: "Sair" });

    await click(leave);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(FAILED);
    expect(document.activeElement).toBe(alert);
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(mocks.leave).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "Sair" }).hasAttribute("disabled")
    ).toBe(false);
  });

  it("a rede que cai antes da resposta também leva o foco à mensagem", async () => {
    mocks.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(<SignedInAs endsWithoutRuntime />);

    await click(screen.getByRole("button", { name: "Sair" }));

    expect(document.activeElement).toBe(screen.getByRole("alert"));
    expect(mocks.leave).not.toHaveBeenCalled();
  });

  it("uma segunda falha traz o foco de volta à mensagem depois de ele sair dela", async () => {
    mocks.fetch.mockResolvedValue({ ok: false });
    render(<SignedInAs endsWithoutRuntime />);
    const leave = screen.getByRole("button", { name: "Sair" });
    await click(leave);
    expect(document.activeElement).toBe(screen.getByRole("alert"));

    await click(leave);

    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("sem runtime não há trabalho guardado: o painel de alterações não enviadas não abre e a sessão só termina", async () => {
    mocks.fetch.mockResolvedValueOnce({ ok: true });
    render(<SignedInAs endsWithoutRuntime />);

    await click(screen.getByRole("button", { name: "Sair" }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" })
    );
    expect(mocks.leave).toHaveBeenCalledTimes(1);
  });
});
