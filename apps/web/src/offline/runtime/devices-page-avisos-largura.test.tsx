// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../../catalog/screen-parts";
import {
  deviceRows,
  SESSION_ENDED_PANEL,
  SESSION_GONE_PANEL,
  SESSION_OLD_PANEL,
  type SignInAgainPanel,
} from "./devices-model";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  loadAuthMethods: vi.fn(),
  sessionEndedHere: vi.fn(),
  snapshot: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { list: () => mocks.list() } },
}));
vi.mock("../../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sign-in/sign-in-model")>()),
  loadAuthMethods: () => mocks.loadAuthMethods(),
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => mocks.snapshot(),
}));
vi.mock("./session-ended", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./session-ended")>()),
  useSessionEndedHere: () => mocks.sessionEndedHere(),
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage, ListSection } = await import("./devices-page");

const OFFLINE_START = /^Sem conexão\./;

const DEVICE: DeviceReadModel = {
  createdAt: "2026-10-01T12:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-000000000002",
  label: "Celular da Ana",
  lastSeenAt: "2026-10-13T10:00:00.000Z",
  revokedAt: null,
};

beforeEach(() => {
  mocks.list.mockReset();
  mocks.loadAuthMethods.mockReset();
  mocks.sessionEndedHere.mockReset();
  mocks.sessionEndedHere.mockReturnValue(null);
  mocks.snapshot.mockReset();
  mocks.snapshot.mockReturnValue(null);
});
afterEach(cleanup);

function renderList(extra: {
  actionError?: string;
  notice?: string;
  panel?: SignInAgainPanel;
  recognition?: { state: "slow"; text: string };
}) {
  return render(
    <ListSection
      actionError={extra.actionError ?? null}
      busy={false}
      confirming={null}
      devices={[DEVICE]}
      endOtherSessions={false}
      loadFailed={null}
      loading={false}
      notice={extra.notice ?? null}
      offline={false}
      onAsk={vi.fn()}
      onCancel={vi.fn()}
      onChoose={vi.fn()}
      onDismiss={vi.fn()}
      online={true}
      onRetry={vi.fn()}
      onRevoke={vi.fn()}
      panel={extra.panel ?? null}
      recognition={extra.recognition ?? null}
      rows={deviceRows([DEVICE], null)}
    />
  );
}

describe("a largura dos avisos de resultado de Aparelhos", () => {
  it("segura o aviso de sucesso na largura da lista", () => {
    renderList({ notice: "Aparelho revogado." });
    const alert = screen.getByText("Aparelho revogado.").closest("[role]");
    expect(alert?.getAttribute("role")).toBe("status");
    expect(alert?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });

  it("segura o aviso de erro na largura da lista", () => {
    renderList({ actionError: "Não deu para revogar." });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Não deu para revogar.");
    expect(alert.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });

  it("segura o aviso de reconhecimento lento na largura da lista", () => {
    renderList({
      recognition: { state: "slow", text: "Demorando a reconhecer." },
    });
    const alert = screen.getByText("Demorando a reconhecer.").closest("[role]");
    expect(alert?.getAttribute("role")).toBe("status");
    expect(alert?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });

  it("segura o aviso de Sem conexão na largura da lista", async () => {
    mocks.list.mockResolvedValue({ devices: [DEVICE] });
    mocks.loadAuthMethods.mockResolvedValue({ emailPassword: false });
    mocks.snapshot.mockReturnValue({ online: false });
    render(<DevicesPage />);
    const text = await screen.findByText(OFFLINE_START);
    const alert = text.closest("[role]");
    expect(alert?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });
});

describe("a largura dos blocos de entrar de novo de Aparelhos", () => {
  it.each([
    ["login antigo", SESSION_OLD_PANEL],
    ["sessão encerrada", SESSION_GONE_PANEL],
  ])("segura o bloco de %s na largura da lista", (_case, panel) => {
    renderList({ panel });
    const block = screen.getByRole("alert");
    expect(block.textContent).toContain(panel.title);
    expect(block.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });

  it("segura o bloco de este navegador desligado na largura da lista", () => {
    mocks.list.mockReturnValue(new Promise(() => undefined));
    mocks.loadAuthMethods.mockReturnValue(new Promise(() => undefined));
    mocks.sessionEndedHere.mockReturnValue({ keptWork: false });
    render(<DevicesPage />);
    const block = screen.getByRole("alert");
    expect(block.textContent).toContain(SESSION_ENDED_PANEL.title);
    expect(block.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });
});
