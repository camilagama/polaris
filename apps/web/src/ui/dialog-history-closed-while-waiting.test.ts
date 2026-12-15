import { describe, expect, it } from "vitest";
import {
  createDialogEntries,
  type EntryHistory,
  entryOf,
} from "./dialog-history";

/**
 * A dialog that opens while a step back is on its way waits for it to land before it writes its entry. If that dialog
 * closes by itself in the meantime (Esc, ×) it must not write one at all: an entry left behind is a "voltar" that does
 * nothing on the phone.
 */
function historyWithSteps() {
  let state: unknown = null;
  const pushed: unknown[] = [];
  const history: EntryHistory = {
    back() {
      state = null;
    },
    pushState(next: unknown) {
      state = next;
      pushed.push(next);
    },
    get state() {
      return state;
    },
  };
  return { history, pushed };
}

describe("dialog entries: a dialog that closes while it waits for a step back", () => {
  it("never writes its entry when the step lands", () => {
    const { history, pushed } = historyWithSteps();
    const stack = createDialogEntries(history, "page");
    const first = stack.push();
    expect(pushed).toHaveLength(1);

    // the first one closes by itself: its entry goes with a step back that has not landed yet
    stack.remove(first);
    const second = stack.push();
    expect(pushed).toHaveLength(1);

    // the second one closes by itself before the step lands: nothing is written for it
    stack.remove(second);
    stack.landed();
    expect(pushed).toHaveLength(1);
    expect(entryOf(history.state)).toBeNull();
  });

  it("writes the entry of a dialog that is still open when the step lands", () => {
    const { history, pushed } = historyWithSteps();
    const stack = createDialogEntries(history, "page");
    stack.remove(stack.push());
    const second = stack.push();
    stack.landed();
    expect(pushed).toHaveLength(2);
    expect(entryOf(history.state)?.id).toBe(second.id);
    expect(second.depth).toBe(1);
  });
});
