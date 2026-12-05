// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PendingWork } from "./update-model";

const QUEUE: PendingWork = { pending: 2, rejected: 1, sending: 3 };
const QUIET_WORK: PendingWork = { pending: 0, rejected: 0, sending: 0 };
const WRITE_PATH = ["sale", "confirm"];

async function loadPage() {
  vi.resetModules();
  const [guard, kept, unsent, writes, dialogs, model] = await Promise.all([
    import("./swap-guard"),
    import("../lib/kept-for-return"),
    import("../lib/unsent-work"),
    import("../lib/writes-in-flight"),
    import("../ui/dialog-history"),
    import("./update-model"),
  ]);
  return { dialogs, guard, kept, model, unsent, writes };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string) {
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function addInput(parent: ParentNode = document.body): HTMLInputElement {
  const input = document.createElement("input");
  parent.append(input);
  return input;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("readPageSwapState: a quiet page", () => {
  it("reports nothing held and the page may swap", async () => {
    const { guard, model } = await loadPage();
    const state = guard.readPageSwapState(model.NO_PENDING_WORK);
    expect(state).toEqual({
      keptDrafts: 0,
      openDialogs: 0,
      screensHolding: 0,
      typedFields: 0,
      work: QUIET_WORK,
      writesInFlight: 0,
    });
  });
});

describe("readPageSwapState: each source moves only its own field", () => {
  it("a draft kept for the way back raises keptDrafts", async () => {
    const { guard, kept } = await loadPage();
    kept.leaveForReturn();
    kept.keepForReturn("sale", { cart: [1] });
    const state = guard.readPageSwapState(QUIET_WORK);
    expect(state).toEqual({
      keptDrafts: 1,
      openDialogs: 0,
      screensHolding: 0,
      typedFields: 0,
      work: QUIET_WORK,
      writesInFlight: 0,
    });
    kept.takeKept("sale");
    expect(guard.readPageSwapState(QUIET_WORK).keptDrafts).toBe(0);
  });

  it("an open dialog of the app raises openDialogs and lowers it when closed", async () => {
    const { guard, dialogs } = await loadPage();
    const close = dialogs.holdOpenDialog();
    expect(guard.readPageSwapState(QUIET_WORK)).toEqual({
      keptDrafts: 0,
      openDialogs: 1,
      screensHolding: 0,
      typedFields: 0,
      work: QUIET_WORK,
      writesInFlight: 0,
    });
    close();
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(0);
  });

  it("a native <dialog open> counts once, and leaves when it closes", async () => {
    const { guard } = await loadPage();
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(0);
    dialog.setAttribute("open", "");
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(1);
    dialog.removeAttribute("open");
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(0);
  });

  it("the native dialog adds to the app's dialogs instead of replacing them", async () => {
    const { guard, dialogs } = await loadPage();
    const close = dialogs.holdOpenDialog();
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(2);
    close();
    expect(guard.readPageSwapState(QUIET_WORK).openDialogs).toBe(1);
  });

  it("screensHolding is yes or no: two marks still read 1", async () => {
    const { guard, unsent } = await loadPage();
    const clearTela = unsent.markUnsentWork("tela");
    expect(guard.readPageSwapState(QUIET_WORK).screensHolding).toBe(1);
    const clearOutra = unsent.markUnsentWork("outra");
    expect(guard.readPageSwapState(QUIET_WORK).screensHolding).toBe(1);
    clearTela();
    expect(guard.readPageSwapState(QUIET_WORK).screensHolding).toBe(1);
    clearOutra();
    expect(guard.readPageSwapState(QUIET_WORK).screensHolding).toBe(0);
  });

  it("a write on its way raises writesInFlight and a read does not", async () => {
    const { guard, writes } = await loadPage();
    const gate = deferred<string>();
    const pending = writes.trackWrite(WRITE_PATH, () => gate.promise);
    expect(guard.readPageSwapState(QUIET_WORK)).toEqual({
      keptDrafts: 0,
      openDialogs: 0,
      screensHolding: 0,
      typedFields: 0,
      work: QUIET_WORK,
      writesInFlight: 1,
    });
    const read = writes.trackWrite(["customer", "list"], () =>
      Promise.resolve("lista")
    );
    expect(guard.readPageSwapState(QUIET_WORK).writesInFlight).toBe(1);
    await read;
    gate.resolve("ok");
    await pending;
    expect(guard.readPageSwapState(QUIET_WORK).writesInFlight).toBe(0);
  });

  it("a write that fails stops holding too", async () => {
    const { guard, writes } = await loadPage();
    const failed = writes.trackWrite(WRITE_PATH, () =>
      Promise.reject(new Error("sem rede"))
    );
    expect(guard.readPageSwapState(QUIET_WORK).writesInFlight).toBe(1);
    await expect(failed).rejects.toThrow("sem rede");
    expect(guard.readPageSwapState(QUIET_WORK).writesInFlight).toBe(0);
  });
});

describe("readPageSwapState: typed fields", () => {
  it("a field typed in outside a dialog counts once watching started", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const input = addInput();
    typeInto(input, "Camila");
    expect(guard.readPageSwapState(QUIET_WORK)).toEqual({
      keptDrafts: 0,
      openDialogs: 0,
      screensHolding: 0,
      typedFields: 1,
      work: QUIET_WORK,
      writesInFlight: 0,
    });
  });

  it("text typed in and then erased stops counting", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const input = addInput();
    typeInto(input, "Camila");
    typeInto(input, "  ");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a value the screen filled, with no input event, is not typing", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    addInput().value = "preenchido pela tela";
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a field inside a dialog does not count by itself", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    typeInto(addInput(dialog), "rascunho");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a field inside a native dialog or an alertdialog does not count either", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const native = document.createElement("dialog");
    const alert = document.createElement("div");
    alert.setAttribute("role", "alertdialog");
    document.body.append(native, alert);
    typeInto(addInput(native), "folha Mais");
    typeInto(addInput(alert), "confirmação");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a field under a wrapper marked data-swap-ignore does not count", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-swap-ignore", "");
    document.body.append(wrapper);
    typeInto(addInput(wrapper), "busca");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a field marked data-swap-ignore does not count", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const input = addInput();
    input.setAttribute("data-swap-ignore", "");
    typeInto(input, "busca");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("two fields typed in count two", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    typeInto(addInput(), "antes");
    typeInto(addInput(), "da leitura");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(2);
  });

  it("a textarea counts like a text input", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const area = document.createElement("textarea");
    document.body.append(area);
    typeInto(area, "observação");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(1);
  });

  it("a checkbox or hidden input is not text, even with a value", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    for (const type of ["checkbox", "hidden"]) {
      const input = addInput();
      input.type = type;
      typeInto(input, "on");
    }
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });

  it("a screen that stops the input event still counts (capture)", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const input = addInput();
    input.addEventListener("input", (event) => event.stopPropagation());
    typeInto(input, "parado");
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(1);
  });

  it("a field removed from the page stops counting", async () => {
    const { guard } = await loadPage();
    guard.watchTypedFields();
    const input = addInput();
    typeInto(input, "some");
    input.remove();
    expect(guard.readPageSwapState(QUIET_WORK).typedFields).toBe(0);
  });
});

describe("readPageSwapState: the queue", () => {
  it("passes the work it was given through, untouched", async () => {
    const { guard } = await loadPage();
    const state = guard.readPageSwapState(QUEUE);
    expect(state.work).toBe(QUEUE);
  });
});

describe("subscribePageSwapState: it calls back when any of the five sources changes", () => {
  it("hears a draft kept and taken back", async () => {
    const { guard, kept } = await loadPage();
    const listener = vi.fn();
    guard.subscribePageSwapState(listener);
    kept.leaveForReturn();
    kept.keepForReturn("sale", { cart: [1] });
    expect(listener).toHaveBeenCalledTimes(1);
    kept.takeKept("sale");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears a dialog opened and closed", async () => {
    const { guard, dialogs } = await loadPage();
    const listener = vi.fn();
    guard.subscribePageSwapState(listener);
    const close = dialogs.holdOpenDialog();
    expect(listener).toHaveBeenCalledTimes(1);
    close();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears unsent work marked and cleared", async () => {
    const { guard, unsent } = await loadPage();
    const listener = vi.fn();
    guard.subscribePageSwapState(listener);
    const clear = unsent.markUnsentWork("tela");
    expect(listener).toHaveBeenCalledTimes(1);
    clear();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears a write start and answer", async () => {
    const { guard, writes } = await loadPage();
    const listener = vi.fn();
    guard.subscribePageSwapState(listener);
    const gate = deferred<void>();
    const pending = writes.trackWrite(WRITE_PATH, () => gate.promise);
    expect(listener).toHaveBeenCalledTimes(1);
    gate.resolve();
    await pending;
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hears typing in a field", async () => {
    const { guard } = await loadPage();
    const listener = vi.fn();
    guard.subscribePageSwapState(listener);
    typeInto(addInput(), "a");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("calls nothing after the cancel it returned, for every source", async () => {
    const { guard, kept, dialogs, unsent, writes } = await loadPage();
    const listener = vi.fn();
    const control = vi.fn();
    guard.subscribePageSwapState(control);
    const stop = guard.subscribePageSwapState(listener);
    stop();
    kept.leaveForReturn();
    kept.keepForReturn("sale", 1);
    kept.takeKept("sale");
    dialogs.holdOpenDialog()();
    unsent.markUnsentWork("tela")();
    await writes.trackWrite(WRITE_PATH, () => Promise.resolve());
    typeInto(addInput(), "a");
    expect(control).toHaveBeenCalledTimes(9);
    expect(listener).not.toHaveBeenCalled();
  });
});
