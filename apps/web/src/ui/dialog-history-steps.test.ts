import { describe, expect, it, vi } from "vitest";
import {
  createDialogEntries,
  type EntryHistory,
  entryOf,
} from "./dialog-history";

/** `back()` is queued, as in the browser; `land()` delivers each queued step followed by its `popstate`. */
function screenHistory() {
  // duas entradas: a da tela (1) e a de antes dela (0), para onde vai um voltar a mais
  let entries: unknown[] = [null, null];
  let index = 1;
  let queued = 0;
  let onStep = (): void => undefined;
  const history: EntryHistory = {
    back() {
      queued += 1;
    },
    pushState(state: unknown) {
      entries = [...entries.slice(0, index + 1), state];
      index += 1;
    },
    get state() {
      return entries[index];
    },
  };
  return {
    history,
    get index() {
      return index;
    },
    land() {
      while (queued > 0) {
        queued -= 1;
        if (index > 0) {
          index -= 1;
          onStep();
        }
      }
    },
    listen(listener: () => void) {
      onStep = listener;
    },
  };
}

function setUp(load = "page") {
  const screen = screenHistory();
  const stack = createDialogEntries(screen.history, load);
  screen.listen(() => stack.landed());
  return { screen, stack };
}

describe("passos atrás da pilha de diálogos", () => {
  it("o formulário aberto logo depois da recarga não herda a entrada velha: um voltar sai dele para a tela", () => {
    const { screen, stack: before } = setUp("before");
    before.push();
    before.push();
    const after = createDialogEntries(screen.history, "after");
    screen.listen(() => after.landed());
    after.settle();
    const dialog = after.push();
    screen.land();
    expect(entryOf(screen.history.state)?.id).toBe(dialog.id);

    screen.history.back();
    screen.land();

    expect(screen.index).toBe(1);
    expect(entryOf(screen.history.state)).toBeNull();
  });

  it("fechar um diálogo depois de a tela ter mudado não volta da tela nova", () => {
    const { screen, stack } = setUp();
    const dialog = stack.push();
    screen.history.pushState({ tela: "outra" }, "");

    stack.remove(dialog);
    screen.land();

    expect(screen.history.state).toEqual({ tela: "outra" });
  });

  it("depois de um voltar da pessoa, o que espera os passos ainda roda", () => {
    const { screen, stack } = setUp();
    const run = vi.fn();
    screen.history.pushState({ tela: "outra" }, "");
    screen.history.back();
    screen.land();

    stack.afterSteps(run);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("a navegação espera também o segundo passo, o da entrada que sobrou", () => {
    const { screen, stack } = setUp();
    const below = stack.push();
    const above = stack.push();
    stack.remove(above);
    stack.remove(below);
    stack.afterSteps(() =>
      screen.history.pushState({ tela: "assinatura" }, "")
    );

    screen.land();

    expect(screen.history.state).toEqual({ tela: "assinatura" });
  });
});
