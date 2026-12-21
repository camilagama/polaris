// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";
import type { GoalOutcome } from "./use-goal-commands";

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
const NO_SAVE = () => Promise.resolve("ok" as const);

function renderCard(
  busyKey: string | null,
  onSave: () => Promise<GoalOutcome> = NO_SAVE
) {
  return render(
    <ActiveGoalCard
      busyKey={busyKey}
      goal={goal}
      onCancel={NO_SAVE}
      onSave={onSave}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
    />
  );
}

async function openEdit(busyKey: string | null) {
  const user = userEvent.setup();
  const view = renderCard(busyKey);
  const edit = screen.getByRole("button", { name: "Editar meta Novembro" });
  if (busyKey === null) {
    await user.click(edit);
  } else {
    view.rerender(
      <ActiveGoalCard
        busyKey={null}
        goal={goal}
        onCancel={NO_SAVE}
        onSave={NO_SAVE}
        organizationId="org"
        timezone="America/Sao_Paulo"
        today="2026-11-19"
      />
    );
    await user.click(edit);
    view.rerender(
      <ActiveGoalCard
        busyKey={busyKey}
        goal={goal}
        onCancel={NO_SAVE}
        onSave={NO_SAVE}
        organizationId="org"
        timezone="America/Sao_Paulo"
        today="2026-11-19"
      />
    );
  }
  expect(
    await screen.findByRole("heading", { name: EDIT_HEADING })
  ).toBeTruthy();
  return user;
}

describe("diálogo de editar meta com o salvamento em curso", () => {
  afterEach(cleanup);

  it("Esc não fecha o diálogo enquanto a própria meta está sendo salva", async () => {
    const user = await openEdit(`update:${GOAL_ID}`);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: EDIT_HEADING })).toBeTruthy();
  });

  it("Esc fecha o diálogo quando o ocupado é o de outra meta", async () => {
    const user = await openEdit("update:0199c2d0-0000-7000-8000-000000000002");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });

  it("Esc fecha o diálogo quando nada está ocupado", async () => {
    const user = await openEdit(null);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });

  it("Salvar com a resposta ok fecha o diálogo", async () => {
    const user = userEvent.setup();
    renderCard(null);
    await user.click(
      screen.getByRole("button", { name: "Editar meta Novembro" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: EDIT_HEADING })).toBeNull()
    );
  });

  it("Salvar com a resposta failed mantém o diálogo aberto", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve("failed" as const));
    renderCard(null, onSave);
    await user.click(
      screen.getByRole("button", { name: "Editar meta Novembro" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await user.keyboard("{Tab}");
    expect(screen.getByRole("heading", { name: EDIT_HEADING })).toBeTruthy();
  });
});
