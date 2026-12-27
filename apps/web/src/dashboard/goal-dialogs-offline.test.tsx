// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";
import { GoalCreateForm } from "./goal-form";
import type { GoalOutcome } from "./use-goal-commands";

// opening a popup on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const connection = vi.hoisted(() => {
  let online = true;
  const listeners = new Set<() => void>();
  return {
    isOnline: () => online,
    set(value: boolean) {
      online = value;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("../lib/browser-connection", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await importOriginal<typeof import("../lib/browser-connection")>()),
    useConnectionOnline: () =>
      useSyncExternalStore(connection.subscribe, connection.isOnline),
  };
});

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

const TITLE = "Sem conexão.";
const SAVE_REASON = "Salvar a meta precisa de conexão.";
const CANCEL_REASON = "Cancelar a meta precisa de conexão.";
const REASON_ID = "connection-required-dialog-text";
const EDIT_DIALOG = { name: /^Editar a meta/ };
const CANCEL_DIALOG = { name: /^Cancelar a meta/ };
const NAME_FIELD = { name: /^Nome/ };
const TARGET_FIELD = { name: /^Valor da meta/ };

const GESTURES = ["toque", "Enter"] as const;
type Gesture = (typeof GESTURES)[number];

async function press(user: UserEvent, button: HTMLElement, gesture: Gesture) {
  if (gesture === "toque") {
    await user.click(button);
    return;
  }
  button.focus();
  await user.keyboard("{Enter}");
}

function keepFocus() {
  return true;
}

function goOffline() {
  act(() => connection.set(false));
}

function goOnline() {
  act(() => connection.set(true));
}

function expectHeld(button: HTMLElement, reason: string) {
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(TITLE)).toBeTruthy();
  expect(document.getElementById(REASON_ID)?.textContent).toBe(reason);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.getAttribute("aria-describedby")).toBe(REASON_ID);
  // off with a reason: it stays reachable, so the reason is read
  expect(button.hasAttribute("disabled")).toBe(false);
}

function expectReleased(button: HTMLElement) {
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(document.getElementById(REASON_ID)).toBeNull();
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(button.getAttribute("aria-describedby")).toBeNull();
}

beforeEach(() => {
  connection.set(true);
});

afterEach(cleanup);

describe("Nova meta sem conexão", () => {
  function renderCreate(
    onSave: (input: unknown) => Promise<boolean>,
    onCancel: () => void = vi.fn()
  ) {
    render(
      <GoalCreateForm
        disabled={false}
        feedback={null}
        finalFocus={keepFocus}
        month="2026-12"
        onCancel={onCancel}
        onDismiss={vi.fn()}
        onDraftChange={vi.fn()}
        onSave={onSave}
        open
        saving={false}
        today="2026-12-01"
      />
    );
  }

  async function fill(user: UserEvent) {
    await user.type(screen.getByRole("textbox", NAME_FIELD), "Natal");
    await user.type(screen.getByRole("textbox", TARGET_FIELD), "5000");
    return screen.getByRole("button", { name: "Criar meta" });
  }

  function expectTyped() {
    expect(
      screen.getByRole<HTMLInputElement>("textbox", NAME_FIELD).value
    ).toBe("Natal");
    expect(
      screen.getByRole<HTMLInputElement>("textbox", TARGET_FIELD).value
    ).toBe("5000");
  }

  it.each(GESTURES)(
    "não envia com %s; quando a conexão volta, envia uma vez e só então",
    async (gesture) => {
      const user = userEvent.setup();
      const onSave = vi.fn(() => Promise.resolve(true));
      renderCreate(onSave);
      const submit = await fill(user);
      goOffline();

      expectHeld(submit, SAVE_REASON);
      await press(user, submit, gesture);
      // Enter in a field submits the form too
      await user.type(screen.getByRole("textbox", TARGET_FIELD), "{Enter}");

      expect(onSave).not.toHaveBeenCalled();
      expectTyped();

      goOnline();
      expectReleased(submit);
      expect(onSave).not.toHaveBeenCalled();

      await press(user, submit, gesture);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Natal", target: "5000.00" })
      );
    }
  );

  it("com conexão não há aviso nem motivo no botão", () => {
    renderCreate(vi.fn(() => Promise.resolve(true)));
    expectReleased(screen.getByRole("button", { name: "Criar meta" }));
  });

  it("sem conexão o Enter ainda aponta o campo que falta, e não envia", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve(true));
    renderCreate(onSave);
    goOffline();
    const target = screen.getByRole("textbox", TARGET_FIELD);

    await user.type(target, "{Enter}");

    await waitFor(() =>
      expect(target.getAttribute("aria-invalid")).toBe("true")
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it("Cancelar continua valendo sem conexão", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderCreate(
      vi.fn(() => Promise.resolve(true)),
      onCancel
    );
    goOffline();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("os diálogos do cartão da meta sem conexão", () => {
  const done = () => Promise.resolve<GoalOutcome>("ok");

  function renderCard(
    props: Partial<Parameters<typeof ActiveGoalCard>[0]> = {}
  ) {
    render(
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

  it.each(GESTURES)(
    "editar não envia com %s; quando a conexão volta, envia uma vez e só então",
    async (gesture) => {
      const user = userEvent.setup();
      const onSave = vi.fn(done);
      renderCard({ onSave });
      fireEvent.click(
        screen.getByRole("button", { name: "Editar meta Novembro" })
      );
      await screen.findByRole("dialog", EDIT_DIALOG);
      await waitFor(() =>
        expect(document.activeElement?.id).toBe(`goal-edit-${GOAL.id}-target`)
      );
      const name = screen.getByRole<HTMLInputElement>("textbox", NAME_FIELD);
      const target = screen.getByRole<HTMLInputElement>(
        "textbox",
        TARGET_FIELD
      );
      await user.clear(name);
      await user.type(name, "Natal");
      const submit = screen.getByRole("button", { name: "Salvar alterações" });
      goOffline();

      expectHeld(submit, SAVE_REASON);
      await press(user, submit, gesture);
      await user.type(target, "{Enter}");

      expect(onSave).not.toHaveBeenCalled();
      expect(name.value).toBe("Natal");
      expect(target.value).toBe("5000,00");

      goOnline();
      expectReleased(submit);
      expect(onSave).not.toHaveBeenCalled();

      await press(user, submit, gesture);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith(GOAL, {
        name: "Natal",
        target: "5000.00",
      });
    }
  );

  it.each(GESTURES)(
    "cancelar não envia com %s; quando a conexão volta, envia uma vez e só então",
    async (gesture) => {
      const user = userEvent.setup();
      const onCancel = vi.fn(done);
      renderCard({ onCancel });
      await user.click(
        screen.getByRole("button", { name: "Mais ações para Novembro" })
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
      );
      const dialog = await screen.findByRole("dialog", CANCEL_DIALOG);
      const confirm = within(dialog).getByRole("button", {
        name: "Cancelar meta",
      });
      goOffline();

      expectHeld(confirm, CANCEL_REASON);
      await press(user, confirm, gesture);

      expect(onCancel).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog", CANCEL_DIALOG)).toBe(dialog);

      goOnline();
      expectReleased(confirm);
      expect(onCancel).not.toHaveBeenCalled();

      await press(user, confirm, gesture);
      expect(onCancel).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  );

  it("Cancelar edição continua fechando sem conexão", async () => {
    const user = userEvent.setup();
    renderCard();
    goOffline();
    await user.click(
      screen.getByRole("button", { name: "Editar meta Novembro" })
    );
    await screen.findByRole("dialog", EDIT_DIALOG);

    await user.click(screen.getByRole("button", { name: "Cancelar edição" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Manter meta continua fechando sem conexão", async () => {
    const user = userEvent.setup();
    renderCard();
    goOffline();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Novembro" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
    );
    const keep = await screen.findByRole("button", { name: "Manter meta" });
    expect(keep.getAttribute("aria-disabled")).toBeNull();

    await user.click(keep);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
