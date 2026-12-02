// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";
import type { GoalOutcome } from "./use-goal-commands";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const GOAL = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Meta de novembro",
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
} as unknown as GoalReadModel;

const EDIT_BUTTON = { name: /^Editar/ };
const CANCEL_EDIT = { name: "Cancelar edição" };
const NAME_FIELD = { name: /^Nome/ };
const onCancel = () => Promise.resolve("ok" as const);
const EDIT_DIALOG = { name: /^Editar a meta/ };
const FAILED_TEXT = "Não deu para salvar. Tente de novo.";

afterEach(cleanup);

async function saveEditing(outcome: GoalOutcome, onDismissFailure = vi.fn()) {
  const onSave = vi.fn(() => Promise.resolve(outcome));
  const feedback = { kind: "error", text: FAILED_TEXT } as const;
  const view = (
    <ActiveGoalCard
      busyKey={null}
      feedback={feedback}
      goal={GOAL}
      onCancel={onCancel}
      onDismissFailure={onDismissFailure}
      onSave={onSave}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
    />
  );
  render(view);
  fireEvent.click(screen.getByRole("button", EDIT_BUTTON));
  const name = (await screen.findByRole(
    "textbox",
    NAME_FIELD
  )) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "Outro nome" } });
  fireEvent.submit(screen.getByRole("dialog").querySelector("form") as Element);
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
}

describe("editar a meta quando o salvamento não volta", () => {
  it("uma falha mantém o diálogo aberto, com o digitado e o erro dentro dele", async () => {
    await saveEditing("failed");
    expect(await screen.findByText(FAILED_TEXT)).toBeTruthy();
    expect(screen.getByRole("dialog", EDIT_DIALOG)).toBeTruthy();
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("Outro nome");
  });

  it("fechar o diálogo depois da falha avisa o painel para tirar o aviso", async () => {
    const onDismissFailure = vi.fn();
    await saveEditing("failed", onDismissFailure);
    fireEvent.click(await screen.findByRole("button", CANCEL_EDIT));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", EDIT_DIALOG)).toBeNull()
    );
    expect(onDismissFailure).toHaveBeenCalledTimes(1);
  });

  it("um conflito fecha o diálogo: a lista é lida de novo", async () => {
    await saveEditing("conflict");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", EDIT_DIALOG)).toBeNull()
    );
  });

  it("depois de sucesso o diálogo fecha", async () => {
    await saveEditing("ok");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", EDIT_DIALOG)).toBeNull()
    );
  });
});
