// @vitest-environment happy-dom
import type { DeviceReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../../catalog/screen-parts";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  loadAuthMethods: vi.fn(),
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
  useRuntimeSnapshot: () => null,
}));
vi.mock("../../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { DevicesPage } = await import("./devices-page");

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
});
afterEach(cleanup);

describe("a largura dos blocos da tela de aparelhos", () => {
  it("segura o cartão de carregando na largura da lista", () => {
    mocks.list.mockReturnValue(new Promise(() => undefined));
    mocks.loadAuthMethods.mockReturnValue(new Promise(() => undefined));
    render(<DevicesPage />);
    const status = screen.getByRole("status", { busy: true });
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    expect(status.textContent).toContain("Carregando seus aparelhos…");
  });

  it("segura o bloco Segurança na largura da lista, com "Trocar senha" à esquerda", async () => {
    mocks.list.mockResolvedValue({ devices: [DEVICE] });
    mocks.loadAuthMethods.mockResolvedValue({ emailPassword: true });
    render(<DevicesPage />);
    const security = await screen.findByRole("region", { name: "Segurança" });
    expect(security.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    const button = screen.getByRole("link", { name: "Trocar senha" });
    expect(button.classList.contains("self-start")).toBe(true);
  });
});
