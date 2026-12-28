// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankRule } from "./payment-profile-draft";
import { PaymentProfileForm } from "./payment-profile-form";

const noop = () => undefined;
const keepFocus = () => true;
const CANCEL = { name: "Cancelar" };
const DISCARD = { name: "Descartar" };
const KEEP_EDITING = { name: "Continuar editando" };
const CREATE = { name: "Criar forma de receber" };
const SAVE = { name: "Salvar alterações" };

const onCancel = vi.fn();
const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
let clock = 0;

function draw(editingName: string | null = null) {
  render(
    <PaymentProfileForm
      confirmDuplicate={false}
      dirty
      draft={{ name: "Maquininha", rules: [blankRule()] }}
      editingName={editingName}
      errors={{}}
      feedback={null}
      finalFocus={keepFocus}
      onAddRule={noop}
      onCancel={onCancel}
      onClosed={noop}
      onDismiss={noop}
      online
      onNameChange={noop}
      onRemoveRule={noop}
      onSubmit={onSubmit}
      onUpdateRule={noop}
      open
      pending={false}
    />
  );
}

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
    acted: onCancel,
    editing: null,
    first: CANCEL,
    target: DISCARD,
    title: "'Cancelar' e depois 'Descartar'",
  },
  {
    acted: onSubmit,
    editing: null,
    first: KEEP_EDITING,
    target: CREATE,
    title: "'Continuar editando' e depois 'Criar forma de receber'",
  },
  {
    acted: onSubmit,
    editing: "Pix",
    first: KEEP_EDITING,
    target: SAVE,
    title: "'Continuar editando' e depois 'Salvar alterações'",
  },
];

beforeEach(() => {
  // the stamp of an event is `performance.now()`: the test says how long passes between two taps
  clock = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  onCancel.mockClear();
  onSubmit.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("'Continuar editando' não envia o formulário", () => {
  // the browser submits when the pressed node is a submit button by the end of the click
  it.each([
    ["um clique", null],
    ["Enter", "{Enter}"],
    ["espaço", " "],
  ])("o botão apertado não vira o de salvar, com %s", async (_, key) => {
    const user = userEvent.setup({ delay: null });
    draw();
    await user.click(button(CANCEL));
    const keep = button(KEEP_EDITING);
    if (key) {
      keep.focus();
      await user.keyboard(key);
    } else {
      await user.click(keep);
    }
    expect(screen.queryByRole("button", KEEP_EDITING)).toBeNull();
    expect(keep.getAttribute("type")).toBe("button");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe.each(PLACES)("$title", (place) => {
  /** Leaves the form one step before `place.first`. */
  async function open() {
    const user = userEvent.setup({ delay: null });
    draw(place.editing);
    if (place.first === KEEP_EDITING) {
      await user.click(button(CANCEL));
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
