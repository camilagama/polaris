// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { GoalsPanel } from "./goals-panel";
import { useGoals } from "./use-goals";

/**
 * What the Metas tab says above the list after a command, with the real cards, dialogs and commands: an answer that
 * closed the dialog is always said on the tab. Only the network and the plan's help are replaced.
 */

const api = vi.hoisted(() => ({
  cancel: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      cancel: (input: unknown) => api.cancel(input),
      list: (input: unknown, options: unknown) => api.list(input, options),
      update: (input: unknown) => api.update(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));
vi.mock("../subscription/limit-help", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../subscription/limit-help")>()),
  LimitHelp: (): ReactNode => null,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

// whole journeys through dialogs and menus: longer than the default on a busy machine
vi.setConfig({ testTimeout: 20_000 });

function goal(id: string, name: string, over: Partial<GoalReadModel> = {}) {
  return {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-12-31",
    id,
    kind: "net_sales",
    name,
    organizationId: "org-1",
    paused: false,
    progress: {
      percent: "30.0",
      periodEnded: false,
      reached: false,
      value: "1500.00",
    },
    settledAt: null,
    startsOn: "2026-12-01",
    status: "active",
    target: "5000.00",
    updatedAt: "2026-12-01T12:00:00.000Z",
    version: 1,
    ...over,
  } as unknown as GoalReadModel;
}

const NAME_FIELD = { name: /^Nome/ };
const CANCELLED_TEXT = /^Meta cancelada/;

const FIRST = goal("0199c2d0-0000-7000-8000-000000000001", "Primeira");
const SECOND = goal("0199c2d0-0000-7000-8000-000000000002", "Segunda");
const FIRST_GONE = goal(FIRST.id, "Primeira", {
  progress: null,
  settledAt: "2026-12-05T12:00:00.000Z",
  status: "cancelled",
});

function Screen() {
  const goals = useGoals("org-1");
  return (
    <GoalsPanel
      actionsHost={document.body}
      goals={goals}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

async function mount(goals: GoalReadModel[]) {
  api.list.mockResolvedValue({ goals });
  render(<Screen />);
  await screen.findByRole("button", { name: `Editar meta ${FIRST.name}` });
}

async function editFirstAndSave() {
  fireEvent.click(
    screen.getByRole("button", { name: `Editar meta ${FIRST.name}` })
  );
  await screen.findByRole("dialog");
  fireEvent.change(screen.getByRole("textbox", NAME_FIELD), {
    target: { value: "Outro nome" },
  });
  const form = screen.getByRole("dialog").querySelector("form");
  if (!form) {
    throw new Error("o diálogo não tem formulário");
  }
  fireEvent.submit(form);
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("editing a goal: what is said once the dialog closes", () => {
  it("says the goal was updated, as a success and not as an error", async () => {
    await mount([FIRST]);
    api.update.mockResolvedValue({ changed: true });

    await editFirstAndSave();
    await dialogGone();

    const said = await screen.findByText("Meta atualizada.");
    expect(said.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why a conflict closed the dialog", async () => {
    await mount([FIRST]);
    api.update.mockRejectedValue({ code: "CONFLICT" });

    await editFirstAndSave();
    await dialogGone();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toBe(
      "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada. A lista foi atualizada; abra a meta de novo para editar."
    );
  });
});

describe("editing a goal that failed", () => {
  it("after the dialog is closed, what the next command says shows again", async () => {
    await mount([FIRST, SECOND]);
    api.update.mockRejectedValue({ code: "BAD_REQUEST" });
    await editFirstAndSave();
    await screen.findByRole("alert");
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLInputElement>("textbox", NAME_FIELD).disabled
      ).toBe(false)
    );
    await userEvent.setup().keyboard("{Escape}");
    await dialogGone();

    api.cancel.mockResolvedValue({ changed: true });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: `Mais ações para ${SECOND.name}` })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: `Cancelar meta ${SECOND.name}`,
      })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancelar meta" })
    );
    await dialogGone();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    const said = await screen.findByText(CANCELLED_TEXT);
    expect(said.closest('[role="status"]')).not.toBeNull();
  });

  it("when the card leaves the list, the failure moves to the tab even with another goal in progress", async () => {
    await mount([FIRST, SECOND]);
    api.update.mockRejectedValue({ status: 502 });
    api.list.mockResolvedValue({ goals: [FIRST_GONE, SECOND] });

    await editFirstAndSave();

    await screen.findByRole("heading", { name: "Encerradas" });
    await dialogGone();
    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
  });
});
