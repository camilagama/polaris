// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_OLD_PANEL } from "./devices-model";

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

const dismiss = vi.fn();

async function pressSignInAgain() {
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
      onDismiss={dismiss}
      online
      onRetry={vi.fn()}
      onRevoke={vi.fn()}
      panel={SESSION_OLD_PANEL}
      recognition={null}
      rows={[]}
    />
  );
  await act(async () => {
    screen.getByRole("button", { name: "Entrar de novo" }).click();
    await Promise.resolve();
  });
}

beforeEach(() => {
  dismiss.mockReset();
  flow.startLogout.mockReset();
  flow.startLogout.mockReturnValue(new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
});

describe("Aparelhos: com a saída de Entrar de novo em curso", () => {
  it("um segundo toque não sai duas vezes", async () => {
    await pressSignInAgain();

    const again = screen.getByRole("button", { name: "Entrar de novo" });
    expect(again.hasAttribute("disabled")).toBe(true);
    await act(async () => {
      again.click();
      await Promise.resolve();
    });
    expect(flow.startLogout).toHaveBeenCalledTimes(1);
  });

  it("Agora não fica desligado e não fecha o painel no meio da saída", async () => {
    await pressSignInAgain();

    const later = screen.getByRole("button", { name: "Agora não" });
    expect(later.hasAttribute("disabled")).toBe(true);
    act(() => later.click());
    expect(dismiss).not.toHaveBeenCalled();
  });
});
