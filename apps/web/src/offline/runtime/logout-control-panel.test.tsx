// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import type { BlockedWorkspace } from "../logout-guard";

const flow = vi.hoisted(() => ({
  discardAndLeave: vi.fn(),
  startLogout: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({}),
}));
vi.mock("./logout-dependencies", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./logout-dependencies")>()),
  logoutDependencies: () => Promise.resolve({}),
}));
vi.mock("./logout-flow", () => flow);

const { LogoutControl, LogoutNotices } = await import("./logout-control");

const workspace: BlockedWorkspace = {
  attention: { items: [{}] as never, waitingBehind: 0 },
  label: "Loja Centro",
  pending: 0,
  reason: "refused",
  sending: 0,
  total: 1,
};
const FAILED_NOW = "Não foi possível sair agora. Tente novamente.";
const SHOW_ATTENTION = { name: "Ver Pendências" };

const press = (name: string) =>
  settleLateRead(() => screen.getByRole("button", { name }).click());

async function openPanel() {
  flow.startLogout.mockResolvedValueOnce({
    blocked: [workspace],
    status: "blocked",
  });
  render(<LogoutControl />);
  await press("Sair");
}

const logoutWithPanel = () => ({
  blocked: [workspace],
  busy: false,
  cancel: vi.fn(),
  discard: vi.fn(),
  message: null,
  showAttention: vi.fn(),
  start: vi.fn(),
});

beforeEach(() => {
  flow.discardAndLeave.mockReset();
  flow.startLogout.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Sair com trabalho não enviado", () => {
  it("Ver Pendências leva à página de Pendências", async () => {
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => undefined);
    await openPanel();

    act(() => screen.getByRole("button", SHOW_ATTENTION).click());

    expect(assign).toHaveBeenCalledWith("/attention");
  });

  it("um erro ao tentar de novo é dito sem tirar o foco do painel", async () => {
    await openPanel();
    const panel = screen.getByRole("alertdialog").parentElement;
    flow.startLogout.mockRejectedValueOnce(new Error("indexeddb"));

    await press("Tentar enviar novamente");

    expect(screen.getByText(FAILED_NOW)).toBeTruthy();
    expect(document.activeElement).toBe(panel);
  });

  it("fora de Pendências o painel oferece Ver Pendências", () => {
    render(<LogoutNotices logout={logoutWithPanel()} />);

    expect(screen.getByRole("button", SHOW_ATTENTION)).toBeTruthy();
  });

  it("na própria página de Pendências não oferece um botão que não leva a lugar nenhum", () => {
    render(<LogoutNotices inAttentionPage logout={logoutWithPanel()} />);

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByRole("button", SHOW_ATTENTION)).toBeNull();
  });
});
