// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";
import type { GoalOutcome } from "./use-goal-commands";

// opening a popup on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const GOAL = {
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
} as GoalReadModel;

const EDIT_BUTTON = { name: "Editar meta Novembro" };
const MENU_BUTTON = { name: "Mais ações para Novembro" };
const EDIT_DIALOG = { name: /^Editar a meta/ };
const CANCEL_DIALOG = { name: /^Cancelar a meta/ };
const CANCEL_ITEM = { name: "Cancelar meta Novembro" };
const CANCEL_EDIT = { name: "Cancelar edição" };
const LEFTOVER = "Não deu para cancelar a outra meta.";

type CardProps = Partial<Parameters<typeof ActiveGoalCard>[0]>;

const done = () => Promise.resolve<GoalOutcome>("ok");

function card(props: CardProps = {}) {
  return (
    <ActiveGoalCard
      busyKey={null}
      goal={GOAL}
      onCancel={done}
      onSave={done}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
      {...props}
    />
  );
}

const buttonNamed = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });

function openEdit() {
  fireEvent.click(screen.getByRole("button", EDIT_BUTTON));
  return screen.findByRole("dialog", EDIT_DIALOG);
}

afterEach(cleanup);

describe("o cartão da meta com um comando em andamento", () => {
  it("não deixa abrir a edição nem o menu de cancelar", async () => {
    const user = userEvent.setup();
    render(card({ busyKey: "create" }));

    await user.click(screen.getByRole("button", EDIT_BUTTON));
    await user.click(screen.getByRole("button", MENU_BUTTON));

    expect(screen.queryByRole("dialog", EDIT_DIALOG)).toBeNull();
    expect(screen.queryByRole("menuitem", CANCEL_ITEM)).toBeNull();
  });

  it("desliga o envio da edição aberta sem dizer que está salvando quando o comando é outro", async () => {
    const view = render(card());
    await openEdit();

    view.rerender(card({ busyKey: "create" }));

    expect(buttonNamed("Salvar alterações").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Salvando…" })).toBeNull();
  });

  it("Esc fecha a confirmação de cancelar quando o comando em andamento é outro", async () => {
    const user = userEvent.setup();
    // the card of a goal just created is drawn while that command still runs
    const view = render(card({ busyKey: "create" }));
    view.rerender(card());
    await user.click(screen.getByRole("button", MENU_BUTTON));
    await user.click(await screen.findByRole("menuitem", CANCEL_ITEM));
    await screen.findByRole("dialog", CANCEL_DIALOG);

    view.rerender(card({ busyKey: "create" }));
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.queryByRole("dialog", CANCEL_DIALOG)).toBeNull()
    );
  });
});

describe("o diálogo de editar a meta", () => {
  it("não traz o erro de um comando anterior ao abrir", async () => {
    render(card({ feedback: { kind: "error", text: LEFTOVER } }));
    const dialog = await openEdit();
    expect(within(dialog).queryByText(LEFTOVER)).toBeNull();
  });

  it("fechar sem ter falhado não apaga o aviso do painel", async () => {
    const onDismissFailure = vi.fn();
    render(card({ onDismissFailure }));
    await openEdit();

    fireEvent.click(screen.getByRole("button", CANCEL_EDIT));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", EDIT_DIALOG)).toBeNull()
    );
    expect(onDismissFailure).not.toHaveBeenCalled();
  });

  it("abre com o foco no valor da meta", async () => {
    render(card());
    await openEdit();
    await waitFor(() =>
      expect(document.activeElement?.id).toBe(`goal-edit-${GOAL.id}-target`)
    );
  });

  it("ao fechar, leva o foco ao Editar mesmo quando o toque não o focou, como no Safari", async () => {
    render(card());
    await openEdit();
    await waitFor(() =>
      expect(document.activeElement?.id).toBe(`goal-edit-${GOAL.id}-target`)
    );

    fireEvent.click(screen.getByRole("button", CANCEL_EDIT));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", EDIT_BUTTON)
      )
    );
  });
});

describe("desistir depois de um cancelamento que falhou", () => {
  it("Manter meta volta a devolver o foco ao menu do cartão", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn(() => Promise.resolve<GoalOutcome>("failed"));
    render(card({ onCancel }));
    const menu = screen.getByRole("button", MENU_BUTTON);
    const askCancel = async () => {
      await user.click(menu);
      await user.click(await screen.findByRole("menuitem", CANCEL_ITEM));
      return screen.findByRole("dialog", CANCEL_DIALOG);
    };
    const dialogGone = () =>
      waitFor(() =>
        expect(screen.queryByRole("dialog", CANCEL_DIALOG)).toBeNull()
      );

    const first = await askCancel();
    await user.click(
      within(first).getByRole("button", { name: "Cancelar meta" })
    );
    await dialogGone();
    expect(onCancel).toHaveBeenCalledTimes(1);

    const second = await askCancel();
    await user.click(
      within(second).getByRole("button", { name: "Manter meta" })
    );
    await dialogGone();

    await waitFor(() => expect(document.activeElement).toBe(menu));
  });
});
