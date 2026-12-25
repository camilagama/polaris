// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../../lib/late-read-test-support";
import { logoutDestination } from "../../lib/sign-in-path";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  forgetDevice: vi.fn(),
  inspectLogout: vi.fn(),
  leave: vi.fn(),
  revokeCurrent: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: { device: { revokeCurrent: mocks.revokeCurrent } },
}));
vi.mock("../../app-shell/signed-in-email", () => ({
  useSignedInEmail: () => "ana@exemplo.com",
}));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: { fetch: mocks.fetch },
}));
vi.mock("./leave-browser", () => ({ leaveAfterSignOut: mocks.leave }));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => ({
    currentDeviceId: () => "0199c2d0-0000-7000-8000-000000000001",
    forgetDevice: mocks.forgetDevice,
    inspectLogout: mocks.inspectLogout,
  }),
}));

const { LogoutControl, SignedInAs } = await import("./logout-control");

const UNREADABLE =
  "Não foi possível verificar o trabalho guardado neste aparelho agora. Tente novamente com conexão, depois que o app terminar de abrir.";
const FAILED_NOW = "Não foi possível sair agora. Tente novamente.";

const leaveButton = () => screen.getByRole("button", { name: "Sair" });

async function leave() {
  await settleLateRead(() => leaveButton().click());
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    mock.mockReset();
  }
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.inspectLogout.mockResolvedValue({ readable: true, workspaces: [] });
  mocks.revokeCurrent.mockResolvedValue({ endedCurrentSession: false });
});

afterEach(() => {
  cleanup();
});

describe("Sair: o pedido ao servidor e o destino", () => {
  it("o pedido de saída leva o cookie, que é o que ele apaga", async () => {
    render(<LogoutControl />);

    await leave();

    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ credentials: "same-origin", method: "POST" })
    );
  });

  it("vai à entrada com o motivo e a página de volta que a tela pediu", async () => {
    render(<LogoutControl reason="saiu" returnTo="/attention" />);

    await leave();

    expect(mocks.leave).toHaveBeenCalledWith(
      logoutDestination({ reason: "saiu", returnTo: "/attention" })
    );
  });

  it("quando a revogação já encerrou a sessão, a falha da saída não prende a pessoa", async () => {
    mocks.revokeCurrent.mockResolvedValue({ endedCurrentSession: true });
    mocks.fetch.mockResolvedValue({ ok: false });
    render(<LogoutControl />);

    await leave();

    expect(mocks.leave).toHaveBeenCalledWith("/");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Sair: o que a tela diz quando não consegue", () => {
  it("sem conseguir olhar o trabalho guardado, explica e não sai", async () => {
    mocks.inspectLogout.mockResolvedValue({ readable: false, workspaces: [] });
    render(<LogoutControl />);

    await leave();

    expect(screen.getByRole("alert").textContent).toContain(UNREADABLE);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("um erro no meio da saída não fica calado", async () => {
    mocks.forgetDevice.mockImplementation(() => {
      throw new Error("storage");
    });
    render(<LogoutControl />);

    await leave();

    expect(screen.getByRole("alert").textContent).toContain(FAILED_NOW);
  });
});

describe.each([
  ["o botão Sair", () => <LogoutControl />],
  ["a linha Entrou como…", () => <SignedInAs />],
])("Sair em curso: %s", (_name, screenOf) => {
  it("diz Saindo… e um segundo toque não sai duas vezes", async () => {
    mocks.fetch.mockReturnValue(new Promise(() => undefined));
    render(screenOf());

    await leave();

    expect(screen.getByRole("status").textContent).toBe("Saindo…");
    expect(leaveButton().hasAttribute("disabled")).toBe(true);
    act(() => leaveButton().click());
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});
