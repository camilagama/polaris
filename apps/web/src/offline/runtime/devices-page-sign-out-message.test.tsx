// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_OLD_PANEL } from "./devices-model";
import type { LogoutFlowResult } from "./logout-flow";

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

const { ListSection } = await import("./devices-page");
const { signOutFailedMessage } = await import("./logout-dependencies");

const FAILED: LogoutFlowResult = { status: "sign_out_failed" };
const SIGN_IN_AGAIN = { name: "Entrar de novo" };

function mount() {
  render(
    <ListSection
      actionError={null}
      busy={false}
      confirming={null}
      devices={[]}
      endOtherSessions={false}
      loadFailed={null}
      loading={false}
      notice={null}
      offline={false}
      onAsk={vi.fn()}
      onCancel={vi.fn()}
      onChoose={vi.fn()}
      onDismiss={vi.fn()}
      online
      onRetry={vi.fn()}
      onRevoke={vi.fn()}
      panel={SESSION_OLD_PANEL}
      recognition={null}
      rows={[]}
    />
  );
}

const panel = () => screen.getByRole("alert");

async function signOutAndFail() {
  const button = screen.getByRole("button", SIGN_IN_AGAIN);
  act(() => {
    button.focus();
  });
  flow.startLogout.mockImplementationOnce(() => {
    (document.activeElement as HTMLElement).blur();
    return Promise.resolve(FAILED);
  });
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
  await screen.findByText(signOutFailedMessage(false));
  return button;
}

beforeEach(() => {
  flow.discardAndLeave.mockReset();
  flow.startLogout.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("Aparelhos: a falha ao sair no painel de entrar de novo", () => {
  it("sem falha, a peça de erro não existe no painel", () => {
    mount();
    expect(panel()?.querySelector("[data-slot=alert]")).toBeNull();
  });

  it("a mensagem fica na peça de erro dentro do painel, que continua com um só alert", async () => {
    mount();
    await signOutAndFail();

    const box = panel() as HTMLElement;
    const piece = box.querySelector("[data-slot=alert]");
    expect(piece).not.toBeNull();
    expect(piece?.className).toContain("border-destructive/30");
    expect(
      within(piece as HTMLElement).getByText(signOutFailedMessage(false))
    ).toBeTruthy();
    expect(screen.getAllByRole("alert")).toEqual([box]);
  });

  it("o foco volta a Entrar de novo e não vai para a mensagem", async () => {
    mount();
    const button = await signOutAndFail();

    expect(document.activeElement).toBe(button);
    const piece = panel()?.querySelector("[data-slot=alert]");
    expect(piece).not.toBeNull();
    expect(piece?.hasAttribute("tabindex")).toBe(false);
  });
});
