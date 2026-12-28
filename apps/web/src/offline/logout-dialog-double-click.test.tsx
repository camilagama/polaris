// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LogoutDialog } from "./logout-dialog";
import type { BlockedWorkspace } from "./logout-guard";

const ASK = { name: "Descartar e sair…" };
const CONFIRM = { name: "Descartar e sair" };
const BACK = { name: "Voltar" };
const STAY = { name: "Ficar conectado" };

const onCancel = vi.fn();
const onDiscard = vi.fn();
let clock = 0;
const noop = () => undefined;

const BLOCKED: BlockedWorkspace[] = [
  {
    attention: { items: [], waitingBehind: 0 },
    label: "Loja Centro",
    pending: 2,
    reason: "offline",
    sending: 0,
    total: 2,
  },
];

type User = ReturnType<typeof userEvent.setup>;

const button = (name: { name: string }) => screen.getByRole("button", name);

/** A finger on the button, as Android Chrome reports it: every tap is a click of its own (`detail` 1). */
const tap = (user: User, target: Element) =>
  user.pointer({ keys: "[TouchA]", target });

/** The second click of a double click of the mouse, on the button that came to stand under the pointer. */
function secondClick(target: Element) {
  fireEvent.pointerDown(target, { pointerType: "mouse" });
  fireEvent.click(target, { detail: 2 });
}

const PLACES = [
  {
    acted: onDiscard,
    first: ASK,
    target: CONFIRM,
    title: "'Descartar e sair…' e depois 'Descartar e sair'",
  },
  {
    acted: onCancel,
    first: BACK,
    target: STAY,
    title: "'Voltar' e depois 'Ficar conectado'",
  },
];

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  onCancel.mockClear();
  onDiscard.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(PLACES)("$title", (place) => {
  /** Leaves the panel one step before `place.first`. */
  async function open() {
    const user = userEvent.setup({ delay: null });
    render(
      <LogoutDialog
        blocked={BLOCKED}
        onCancel={onCancel}
        onDiscard={onDiscard}
        onRetry={noop}
      />
    );
    if (place.first === BACK) {
      await user.click(button(ASK));
      clock += 800;
    }
    return user;
  }

  it("um clique duplo do mouse para no passo novo; o clique seguinte age uma vez", async () => {
    const user = await open();
    await user.click(button(place.first));
    secondClick(button(place.target));
    expect(place.acted).not.toHaveBeenCalled();
    expect(button(place.target)).toBeTruthy();

    await user.click(button(place.target));
    expect(place.acted).toHaveBeenCalledTimes(1);
  });

  it("dois toques em menos de 500 ms param no passo novo; o toque depois de ler age uma vez", async () => {
    const user = await open();
    await tap(user, button(place.first));
    clock += 200;
    await tap(user, button(place.target));
    expect(place.acted).not.toHaveBeenCalled();

    clock += 800;
    await tap(user, button(place.target));
    expect(place.acted).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["espaço", " "],
  ])(
    "o teclado age sem espera, com %s, logo depois de um toque",
    async (_, key) => {
      const user = await open();
      await tap(user, button(place.first));
      button(place.target).focus();
      await user.keyboard(key);
      expect(place.acted).toHaveBeenCalledTimes(1);
    }
  );
});
