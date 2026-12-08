// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { categoryFormOrigin, useFormDialog } from "./use-form-dialog";

interface Item {
  id: string;
  version: number;
}

interface Draft {
  note: string;
}

const itemA: Item = { id: "a", version: 1 };
const itemB: Item = { id: "b", version: 1 };
const draftOne: Draft = { note: "primeiro" };
const draftTwo: Draft = { note: "segundo" };

const onOpen = vi.fn();
const originOf = vi.fn();

function mountDialog(initialBusy = false) {
  return renderHook(
    ({ busy }) => useFormDialog<Item, Draft>({ busy, onOpen, originOf }),
    { initialProps: { busy: initialBusy } }
  );
}

type Mounted = ReturnType<typeof mountDialog>;

function pressEsc(mounted: Mounted) {
  act(() => {
    mounted.result.current.dialog.onOpenChange(false);
  });
  act(() => {
    mounted.result.current.dialog.onOpenChangeComplete(false);
  });
}

function cancel(mounted: Mounted) {
  act(() => {
    mounted.result.current.close();
  });
  act(() => {
    mounted.result.current.dialog.onOpenChangeComplete(false);
  });
}

function open(mounted: Mounted, target: Item | "new", pressed?: HTMLElement) {
  act(() => {
    mounted.result.current.openForm(target, pressed);
  });
}

function type(mounted: Mounted, draft: Draft | null) {
  act(() => {
    mounted.result.current.onDraftChange(draft);
  });
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

beforeEach(() => {
  onOpen.mockReset();
  originOf.mockReset();
  originOf.mockReturnValue(() => null);
});

describe("useFormDialog", () => {
  it("starts closed and opens the new form or an item with their own keys", () => {
    const mounted = mountDialog();
    expect(mounted.result.current.open).toBe(false);
    expect(mounted.result.current.formKey).toBe("closed");
    expect(mounted.result.current.editing).toBeNull();
    expect(mounted.result.current.keptDraft).toBeUndefined();

    open(mounted, "new");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(mounted.result.current.open).toBe(true);
    expect(mounted.result.current.formKey).toBe("new:0");
    expect(mounted.result.current.editing).toBeNull();

    const item = { id: "a", version: 2 };
    open(mounted, item);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(mounted.result.current.formKey).toBe("a:2");
    expect(mounted.result.current.editing).toBe(item);
  });

  it("Esc closes the dialog but keeps the form until it has finished closing, then the next new form restarts", () => {
    const mounted = mountDialog();
    open(mounted, itemA);

    act(() => {
      mounted.result.current.dialog.onOpenChange(false);
    });
    expect(mounted.result.current.open).toBe(false);
    expect(mounted.result.current.formKey).toBe("a:1");
    expect(mounted.result.current.editing).toBe(itemA);

    act(() => {
      mounted.result.current.dialog.onOpenChangeComplete(false);
    });
    expect(mounted.result.current.formKey).toBe("closed");
    expect(mounted.result.current.editing).toBeNull();

    open(mounted, "new");
    expect(mounted.result.current.formKey).toBe("new:1");
  });

  it("each opening of the new form starts a key of its own", () => {
    const mounted = mountDialog();
    open(mounted, "new");
    expect(mounted.result.current.formKey).toBe("new:0");
    pressEsc(mounted);
    open(mounted, "new");
    expect(mounted.result.current.formKey).toBe("new:1");
    pressEsc(mounted);
    open(mounted, "new");
    expect(mounted.result.current.formKey).toBe("new:2");
  });

  it("a running command holds Esc and Fechar, and asking to open changes nothing", () => {
    const mounted = mountDialog(true);
    open(mounted, "new");

    act(() => {
      mounted.result.current.dialog.onOpenChange(false);
    });
    expect(mounted.result.current.open).toBe(true);

    mounted.rerender({ busy: false });
    act(() => {
      mounted.result.current.dialog.onOpenChange(true);
    });
    expect(mounted.result.current.open).toBe(true);

    act(() => {
      mounted.result.current.dialog.onOpenChange(false);
    });
    expect(mounted.result.current.open).toBe(false);

    open(mounted, "new");
    act(() => {
      mounted.result.current.dialog.onOpenChange(true);
    });
    expect(mounted.result.current.open).toBe(true);
    expect(mounted.result.current.formKey).toBe("new:0");
  });

  it("asking to open from outside never opens a closed dialog, busy or not", () => {
    const mounted = mountDialog(true);
    act(() => {
      mounted.result.current.dialog.onOpenChange(true);
    });
    expect(mounted.result.current.open).toBe(false);
    expect(mounted.result.current.formKey).toBe("closed");

    mounted.rerender({ busy: false });
    act(() => {
      mounted.result.current.dialog.onOpenChange(true);
    });
    expect(mounted.result.current.open).toBe(false);
    expect(mounted.result.current.formKey).toBe("closed");
  });

  it("Esc keeps the draft for the next opening and Cancelar throws it away", () => {
    const mounted = mountDialog();
    open(mounted, "new");
    type(mounted, draftOne);
    pressEsc(mounted);
    open(mounted, "new");
    expect(mounted.result.current.keptDraft).toBe(draftOne);

    type(mounted, draftTwo);
    cancel(mounted);
    open(mounted, "new");
    expect(mounted.result.current.keptDraft).toBeUndefined();
  });

  it("clearing the draft with null forgets what was kept", () => {
    const mounted = mountDialog();
    open(mounted, "new");
    type(mounted, draftOne);
    type(mounted, null);
    pressEsc(mounted);
    open(mounted, "new");
    expect(mounted.result.current.keptDraft).toBeUndefined();
  });

  it("the draft of one item is not shown on another, and comes back on the same one", () => {
    const mounted = mountDialog();
    open(mounted, itemA);
    type(mounted, draftOne);
    pressEsc(mounted);

    open(mounted, itemB);
    expect(mounted.result.current.keptDraft).toBeUndefined();
    pressEsc(mounted);

    open(mounted, itemA);
    expect(mounted.result.current.keptDraft).toBe(draftOne);
  });

  it("the draft of the new form is not shown on an item", () => {
    const mounted = mountDialog();
    open(mounted, "new");
    type(mounted, draftOne);
    pressEsc(mounted);

    open(mounted, itemA);
    expect(mounted.result.current.keptDraft).toBeUndefined();
  });

  it("the same item in another version has a new key and keeps the draft", () => {
    const mounted = mountDialog();
    open(mounted, itemA);
    type(mounted, draftOne);
    pressEsc(mounted);

    open(mounted, { id: "a", version: 3 });
    expect(mounted.result.current.formKey).toBe("a:3");
    expect(mounted.result.current.keptDraft).toBe(draftOne);
  });

  it("an item with no version keeps one key and its draft, and another item starts over", () => {
    const mounted = renderHook(() =>
      useFormDialog<{ id: string }, Draft>({ busy: false, onOpen, originOf })
    );
    act(() => mounted.result.current.openForm({ id: "a" }));
    expect(mounted.result.current.formKey).toBe("a:0");
    act(() => mounted.result.current.onDraftChange(draftOne));
    act(() => mounted.result.current.dialog.onOpenChange(false));
    act(() => mounted.result.current.dialog.onOpenChangeComplete(false));

    act(() => mounted.result.current.openForm({ id: "a" }));
    expect(mounted.result.current.keptDraft).toBe(draftOne);
    act(() => mounted.result.current.dialog.onOpenChange(false));
    act(() => mounted.result.current.dialog.onOpenChangeComplete(false));
    act(() => mounted.result.current.openForm({ id: "b" }));
    expect(mounted.result.current.formKey).toBe("b:0");
    expect(mounted.result.current.keptDraft).toBeUndefined();
  });

  it("the focus goes back to the button that opened the form while it is on the page", () => {
    const button = document.createElement("button");
    document.body.append(button);
    const fallback = document.createElement("button");
    originOf.mockReturnValue(() => fallback);

    const mounted = mountDialog();
    open(mounted, itemA, button);
    expect(mounted.result.current.finalFocus()).toBe(button);
    expect(originOf).toHaveBeenCalledWith(itemA);
  });

  it("the focus goes to the fallback when the button left the page, and to the default when there is none", () => {
    const gone = document.createElement("button");
    const fallback = document.createElement("button");
    originOf.mockReturnValue(() => fallback);

    const mounted = mountDialog();
    open(mounted, itemA, gone);
    expect(mounted.result.current.finalFocus()).toBe(fallback);

    originOf.mockReturnValue(() => null);
    open(mounted, itemA, gone);
    expect(mounted.result.current.finalFocus()).toBe(true);
  });

  it("each opening replaces the button the focus goes back to, and the fallback is asked when the form closes", () => {
    const first = document.createElement("button");
    document.body.append(first);
    let fallback = document.createElement("button");
    originOf.mockReturnValue(() => fallback);

    const mounted = mountDialog();
    open(mounted, itemA, first);
    expect(mounted.result.current.finalFocus()).toBe(first);

    open(mounted, itemA);
    expect(mounted.result.current.finalFocus()).toBe(fallback);

    fallback = document.createElement("button");
    expect(mounted.result.current.finalFocus()).toBe(fallback);
  });
});

describe("categoryFormOrigin", () => {
  function addNewButton() {
    const button = document.createElement("button");
    button.dataset.categoryNew = "";
    document.body.append(button);
    return button;
  }

  function addRow(id: string) {
    const row = document.createElement("li");
    row.dataset.categoryId = id;
    const menu = document.createElement("button");
    menu.dataset.categoryMenu = "";
    row.append(menu);
    document.body.append(row);
    return menu;
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("a new category goes back to the Nova categoria button", () => {
    const newButton = addNewButton();
    addRow("c1");
    expect(categoryFormOrigin<{ id: string }>("new")()).toBe(newButton);
  });

  it("an existing category goes back to the menu of its row", () => {
    addNewButton();
    addRow("c2");
    const menu = addRow("c1");
    expect(categoryFormOrigin({ id: "c1" })()).toBe(menu);
  });

  it("a category whose row left the list goes back to the Nova categoria button", () => {
    const newButton = addNewButton();
    addRow("c2");
    expect(categoryFormOrigin({ id: "c1" })()).toBe(newButton);
  });
});
