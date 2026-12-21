// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const GOAL_ID = "0199c2d0-0000-7000-8000-000000000001";
const goal: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: GOAL_ID,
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

const EDIT_HEADING = "Editar a meta Novembro";
const OTHER_GOAL_ID = "0199c2d0-0000-7000-8000-000000000002";
const done = () => Promise.resolve("ok" as const);

function card(busyKey: string | null) {
  return (
    <ActiveGoalCard
      busyKey={busyKey}
      goal={goal}
      onCancel={done}
      onSave={done}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
    />
  );
}

async function openEdit(busyKey: string | null) {
  const user = userEvent.setup();
  const view = render(card(null));
  await user.click(
    screen.getByRole("button", { name: "Editar meta Novembro" })
  );
  expect(
    await screen.findByRole("heading", { name: EDIT_HEADING })
  ).toBeTruthy();
  view.rerender(card(busyKey));
  return { user, view };
}

describe("diálogo de editar meta com o salvamento em curso", () => {
  afterEach(cleanup);

  it("Esc não fecha o diálogo enquanto a própria meta está sendo salva, e fecha assim que o salvamento acaba", async () => {
    const { user, view } = await openEdit(`update:${GOAL_ID}`);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: EDIT_HEADING })).toBeTruthy();
    view.rerender(card(null));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });

  it("Esc fecha o diálogo quando o ocupado é o de outra meta", async () => {
    const { user } = await openEdit(`update:${OTHER_GOAL_ID}`);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });

  it("Esc fecha o diálogo quando nada está ocupado", async () => {
    const { user } = await openEdit(null);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });
});
