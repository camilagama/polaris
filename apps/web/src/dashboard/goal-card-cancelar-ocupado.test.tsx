// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const goal: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Novembro",
  organizationId: "org",
  paused: false,
  progress: {
    percent: "30.0",
    periodEnded: false,
    reached: false,
    value: "1500.00",
  },
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
};

const done = () => Promise.resolve("ok" as const);
const CANCEL_TITLE = /Cancelar a meta/;

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function card(busyKey: string | null, onCancel = done) {
  return (
    <ActiveGoalCard
      busyKey={busyKey}
      goal={goal}
      onCancel={onCancel}
      onSave={done}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
    />
  );
}

/** The card with its cancel dialog open; the tests then rerender it with the `busyKey` of the command on its way. */
async function openDialog(onCancel = done) {
  const user = userEvent.setup();
  const view = render(card(null, onCancel));
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Novembro" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
  );
  await screen.findByRole("heading", { name: CANCEL_TITLE });
  return { user, view };
}

/** Dispatches Esc straight to the focused element: the keyboard of user-event waits on a timer that the fake clock of the test holds back. */
function pressEscape() {
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: "Escape",
  });
}

const keep = () => screen.getByRole("button", { name: "Manter meta" });

describe("o diálogo de cancelar a meta", () => {
  it("sem comando em andamento, os dois botões estão ligados e Cancelar meta pede o cancelamento uma vez", async () => {
    const onCancel = vi.fn(done);
    const { user } = await openDialog(onCancel);
    const confirm = screen.getByRole("button", { name: "Cancelar meta" });
    expect(keep().hasAttribute("aria-disabled")).toBe(false);
    expect(confirm.hasAttribute("aria-disabled")).toBe(false);
    await user.click(confirm);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledWith(goal);
  });

  it("sem comando em andamento, Esc fecha o diálogo", async () => {
    const { user } = await openDialog();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: CANCEL_TITLE })).toBeNull()
    );
  });

  it("com o cancelamento desta meta a caminho, diz Cancelando…, os dois botões ficam desligados e nenhum clique faz nada", async () => {
    const onCancel = vi.fn(done);
    const { user, view } = await openDialog(onCancel);
    view.rerender(card(`cancel:${goal.id}`, onCancel));
    const confirm = await screen.findByRole("button", { name: "Cancelando…" });
    expect(confirm.getAttribute("aria-disabled")).toBe("true");
    expect(keep().getAttribute("aria-disabled")).toBe("true");
    await user.click(confirm);
    await user.click(keep());
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: CANCEL_TITLE })).toBeTruthy();
  });

  it("com o cancelamento desta meta a caminho, Esc não fecha o diálogo, e sem ele o mesmo Esc fecha", async () => {
    const { view } = await openDialog();
    view.rerender(card(`cancel:${goal.id}`));
    await screen.findByRole("button", { name: "Cancelando…" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    pressEscape();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByRole("heading", { name: CANCEL_TITLE })).toBeTruthy();
    view.rerender(card(null));
    pressEscape();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.queryByRole("heading", { name: CANCEL_TITLE })).toBeNull();
  });

  it("com outro comando a caminho (a meta editada, por exemplo), os dois botões ficam desligados e o rótulo continua Cancelar meta", async () => {
    const onCancel = vi.fn(done);
    const { user, view } = await openDialog(onCancel);
    view.rerender(card("update:outra-meta", onCancel));
    const confirm = await screen.findByRole("button", {
      name: "Cancelar meta",
    });
    expect(confirm.getAttribute("aria-disabled")).toBe("true");
    expect(keep().getAttribute("aria-disabled")).toBe("true");
    await user.click(confirm);
    await user.click(keep());
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: CANCEL_TITLE })).toBeTruthy();
  });
});
