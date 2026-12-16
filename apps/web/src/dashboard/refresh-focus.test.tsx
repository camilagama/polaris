// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "./dashboard-page";

/**
 * "Atualizar" of the Resultado and of the Metas while the read is under way: the button says `aria-disabled` and
 * keeps the focus (a native `disabled` drops it on the body), and a second press, by click or Enter, asks for nothing.
 * With a command running in the Metas it stays natively off.
 */

interface Store<T> {
  listeners: Set<() => void>;
  value: T;
}

const h = vi.hoisted(() => ({
  commands: { busy: null as string | null },
  goals: {
    listeners: new Set<() => void>(),
    value: null as unknown,
  } as Store<unknown>,
  goalsReload: vi.fn(),
  refresh: vi.fn(),
  result: {
    listeners: new Set<() => void>(),
    value: null as unknown,
  } as Store<unknown>,
}));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => ({
    busy: h.commands.busy,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: vi.fn(),
    feedback: null,
    update: vi.fn(),
  }),
}));
vi.mock("./use-goals", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useGoals: () => ({
      reload: h.goalsReload,
      state: useSyncExternalStore(
        (listener) => {
          h.goals.listeners.add(listener);
          return () => h.goals.listeners.delete(listener);
        },
        () => h.goals.value
      ),
    }),
  };
});
vi.mock("./use-period-summary", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useComparisonReads: () => ({ comparison: null, salesComparison: null }),
    usePeriodSummary: () => ({
      refresh: h.refresh,
      state: useSyncExternalStore(
        (listener) => {
          h.result.listeners.add(listener);
          return () => h.result.listeners.delete(listener);
        },
        () => h.result.value
      ),
    }),
  };
});

const NOW = new Date("2026-10-25T15:00:00.000Z");
const REFRESH_RESULT = { name: /^Atualizar$/ };
const METAS_TAB = { name: /Metas/ };
const REFRESH_GOALS = { name: "Atualizar metas" };

function notify(store: Store<unknown>, value: unknown) {
  store.value = value;
  act(() => {
    for (const listener of store.listeners) {
      listener();
    }
  });
}

const resultState = (isLoading: boolean) => ({
  error: null,
  isLoading,
  serverFailed: false,
  source: "server",
  summary: null,
});
const goalsState = (isLoading: boolean) => ({
  error: null,
  goals: [],
  isLoading,
});

function show() {
  h.result.value = resultState(false);
  h.goals.value = goalsState(false);
  return render(<DashboardPage />);
}

const resultButton = () => screen.getByRole("button", REFRESH_RESULT);
const goalsButton = () => screen.getByRole("button", REFRESH_GOALS);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  h.goalsReload.mockReset();
  h.commands.busy = null;
  h.result.listeners.clear();
  h.goals.listeners.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Atualizar do Resultado durante a leitura", () => {
  it("fica aria-disabled, sem disabled, e mantém o foco durante e depois da leitura", async () => {
    const user = userEvent.setup({ delay: null });
    show();
    await user.click(resultButton());
    expect(h.refresh).toHaveBeenCalledTimes(1);
    notify(h.result, resultState(true));
    expect(document.activeElement).toBe(resultButton());
    expect((resultButton() as HTMLButtonElement).disabled).toBe(false);
    expect(resultButton().getAttribute("aria-disabled")).toBe("true");
    notify(h.result, resultState(false));
    expect(document.activeElement).toBe(resultButton());
    expect(resultButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("um segundo toque, por clique ou Enter, não pede outra leitura", async () => {
    const user = userEvent.setup({ delay: null });
    show();
    await user.click(resultButton());
    notify(h.result, resultState(true));
    await user.click(resultButton());
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("Atualizar das Metas durante a leitura", () => {
  async function openGoals(user: ReturnType<typeof userEvent.setup>) {
    show();
    await user.click(screen.getByRole("tab", METAS_TAB));
  }

  it("fica aria-disabled, sem disabled, e mantém o foco durante e depois da leitura", async () => {
    const user = userEvent.setup({ delay: null });
    await openGoals(user);
    await user.click(goalsButton());
    expect(h.goalsReload).toHaveBeenCalledTimes(1);
    notify(h.goals, goalsState(true));
    expect(document.activeElement).toBe(goalsButton());
    expect((goalsButton() as HTMLButtonElement).disabled).toBe(false);
    expect(goalsButton().getAttribute("aria-disabled")).toBe("true");
    notify(h.goals, goalsState(false));
    expect(document.activeElement).toBe(goalsButton());
    expect(goalsButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("um segundo toque, por clique ou Enter, não pede outra leitura", async () => {
    const user = userEvent.setup({ delay: null });
    await openGoals(user);
    await user.click(goalsButton());
    notify(h.goals, goalsState(true));
    await user.click(goalsButton());
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(h.goalsReload).toHaveBeenCalledTimes(1);
  });

  it("com um comando em curso continua disabled", async () => {
    const user = userEvent.setup({ delay: null });
    h.commands.busy = "create";
    await openGoals(user);
    expect((goalsButton() as HTMLButtonElement).disabled).toBe(true);
  });
});
