import { describe, expect, it, vi } from "vitest";
import {
  changedIds,
  draftText,
  type FieldDrafts,
  type SaveRun,
  savedSectionText,
  saveOneAfterAnother,
  withDraft,
  withoutDraft,
} from "./product-variant-drafts";

const frozen = (drafts: FieldDrafts): FieldDrafts =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(drafts).map(([id, draft]) => [id, Object.freeze(draft)])
    )
  );

describe("draftText", () => {
  it("shows the saved text when there is no draft", () => {
    expect(draftText({}, "v1", "ABC")).toBe("ABC");
  });

  it("shows what was typed while the saved text is the one the draft started from", () => {
    const drafts = withDraft({}, "v1", "ABC", "XYZ");

    expect(draftText(drafts, "v1", "ABC")).toBe("XYZ");
  });

  it("shows the saved text when it changed from elsewhere and left the draft stale", () => {
    const drafts = withDraft({}, "v1", "ABC", "XYZ");

    expect(draftText(drafts, "v1", "")).toBe("");
    expect(draftText(drafts, "v1", "NEW")).toBe("NEW");
  });

  it("remembers the saved text of the moment the draft was made, not the typed one", () => {
    expect(draftText(withDraft({}, "v1", "ABC", "XYZ"), "v1", "ABC")).toBe(
      "XYZ"
    );
    expect(draftText(withDraft({}, "v1", "", ""), "v1", "")).toBe("");
    const fromEmpty = withDraft({}, "v1", "", "XYZ");
    expect(draftText(fromEmpty, "v1", "")).toBe("XYZ");
    expect(draftText(fromEmpty, "v1", "XYZ")).toBe("XYZ");
    expect(draftText(fromEmpty, "v1", "OTHER")).toBe("OTHER");
  });

  it("keeps the drafts of the other variants apart", () => {
    const drafts = withDraft({}, "v1", "A", "A1");

    expect(draftText(drafts, "v2", "B")).toBe("B");
  });
});

describe("changedIds", () => {
  it("lists only the ids whose field differs from the saved text, in the order of the list", () => {
    let drafts: FieldDrafts = {};
    drafts = withDraft(drafts, "v3", "C", "C2");
    drafts = withDraft(drafts, "v1", "A", "A2");
    drafts = withDraft(drafts, "v2", "B", "B");

    const rows = [
      { id: "v1", saved: "A" },
      { id: "v2", saved: "B" },
      { id: "v3", saved: "C" },
    ];

    expect(changedIds(drafts, rows)).toEqual(["v1", "v3"]);
  });

  it("does not count a field typed and then erased back to the saved text", () => {
    const typed = withDraft({}, "v1", "A", "A2");
    const erased = withDraft(typed, "v1", "A", "A");

    expect(changedIds(typed, [{ id: "v1", saved: "A" }])).toEqual(["v1"]);
    expect(changedIds(erased, [{ id: "v1", saved: "A" }])).toEqual([]);
  });

  it("does not count a stale draft", () => {
    const drafts = withDraft({}, "v1", "A", "A2");

    expect(changedIds(drafts, [{ id: "v1", saved: "" }])).toEqual([]);
  });

  it("counts a field cleared from a saved text", () => {
    const drafts = withDraft({}, "v1", "A", "");

    expect(changedIds(drafts, [{ id: "v1", saved: "A" }])).toEqual(["v1"]);
  });

  it("returns an empty list for an empty list of rows", () => {
    expect(changedIds(withDraft({}, "v1", "A", "A2"), [])).toEqual([]);
  });
});

describe("withDraft and withoutDraft", () => {
  it("does not mutate the drafts they receive", () => {
    const input = frozen({ v1: { base: "A", text: "A2" } });

    const added = withDraft(input, "v2", "B", "B2");
    const replaced = withDraft(input, "v1", "A", "A3");
    const removed = withoutDraft(input, "v1");

    expect(added).not.toBe(input);
    expect(replaced).not.toBe(input);
    expect(removed).not.toBe(input);
    expect(input).toEqual({ v1: { base: "A", text: "A2" } });
    expect(added).toEqual({
      v1: { base: "A", text: "A2" },
      v2: { base: "B", text: "B2" },
    });
    expect(replaced).toEqual({ v1: { base: "A", text: "A3" } });
    expect(removed).toEqual({});
  });

  it("returns an equal object when there is no draft to remove", () => {
    const input = frozen({ v1: { base: "A", text: "A2" } });

    const result = withoutDraft(input, "v9");

    expect(result).toEqual(input);
    expect(Object.keys(result)).toEqual(["v1"]);
  });

  it("makes the field show the saved text again once its draft is removed", () => {
    const drafts = withDraft({}, "v1", "A", "A2");

    expect(draftText(withoutDraft(drafts, "v1"), "v1", "A")).toBe("A");
  });
});

describe("savedSectionText", () => {
  it("says nothing changed when the server saw no change, whatever the other texts are", () => {
    expect(savedSectionText(0, "Um salvo.", "Vários salvos.")).toBe(
      "Nada mudou."
    );
    expect(savedSectionText(0, "", "")).toBe("Nada mudou.");
  });

  it("uses the text for one when exactly one was saved", () => {
    expect(savedSectionText(1, "Um salvo.", "Vários salvos.")).toBe(
      "Um salvo."
    );
  });

  it("uses the text for several when two or more were saved", () => {
    expect(savedSectionText(2, "Um salvo.", "Vários salvos.")).toBe(
      "Vários salvos."
    );
    expect(savedSectionText(7, "Um salvo.", "Vários salvos.")).toBe(
      "Vários salvos."
    );
  });
});

interface Row {
  id: string;
}

interface Answer {
  changed: boolean;
  configuration: { productVersion: number };
}

const answer = (changed: boolean, productVersion: number): Answer => ({
  changed,
  configuration: { productVersion },
});

const microtasks = () =>
  Array.from({ length: 10 }).reduce<Promise<void>>(
    (turns) => turns.then(() => undefined),
    Promise.resolve()
  );

/**
 * A `send` whose every call waits for the test to settle it, so the test decides when each save "arrives" and can see
 * how many are in the air at once.
 */
function controlledSend() {
  const calls: { row: Row; version: number }[] = [];
  const settlers: {
    resolve: (value: Answer) => void;
    reject: (error: unknown) => void;
  }[] = [];
  let inFlight = 0;
  let peak = 0;
  const send = (row: Row, version: number) => {
    calls.push({ row, version });
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    return new Promise<Answer>((resolve, reject) => {
      settlers.push({
        reject: (error) => {
          inFlight -= 1;
          reject(error);
        },
        resolve: (value) => {
          inFlight -= 1;
          resolve(value);
        },
      });
    });
  };
  return {
    calls,
    peak: () => peak,
    send,
    settle: (index: number) => {
      const settler = settlers[index];
      if (settler === undefined) {
        throw new Error(`the call ${index} was never sent`);
      }
      return settler;
    },
  };
}

const rows: Row[] = [{ id: "v1" }, { id: "v2" }, { id: "v3" }];

describe("saveOneAfterAnother", () => {
  it("sends one row at a time, each with the version the previous answer brought", async () => {
    const control = controlledSend();
    const onSaved = vi.fn<(row: Row, result: Answer) => void>();
    const run = saveOneAfterAnother(rows, 10, control.send, onSaved);

    await microtasks();
    expect(control.calls).toEqual([{ row: rows[0], version: 10 }]);
    expect(onSaved).not.toHaveBeenCalled();

    const first = answer(true, 11);
    control.settle(0).resolve(first);
    await microtasks();
    expect(control.calls).toEqual([
      { row: rows[0], version: 10 },
      { row: rows[1], version: 11 },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenLastCalledWith(rows[0], first);

    const second = answer(false, 12);
    control.settle(1).resolve(second);
    await microtasks();
    expect(control.calls).toEqual([
      { row: rows[0], version: 10 },
      { row: rows[1], version: 11 },
      { row: rows[2], version: 12 },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenLastCalledWith(rows[1], second);

    const third = answer(true, 13);
    control.settle(2).resolve(third);
    const result = await run;

    expect(control.peak()).toBe(1);
    expect(onSaved.mock.calls).toEqual([
      [rows[0], first],
      [rows[1], second],
      [rows[2], third],
    ]);
    expect(result).toEqual({ changed: 2, failed: null });
  });

  it("counts only the answers the server saw as a change", async () => {
    const answers = [answer(false, 2), answer(false, 3), answer(true, 4)];
    const send = vi.fn((_row: Row, _version: number) => {
      const next = answers.shift();
      if (next === undefined) {
        throw new Error("more sends than answers");
      }
      return Promise.resolve(next);
    });

    const result = await saveOneAfterAnother(rows, 1, send, () => undefined);

    expect(result).toEqual({ changed: 1, failed: null });
    expect(send.mock.calls.map(([, version]) => version)).toEqual([1, 2, 3]);
  });

  it("stops at the first failure, says which row it was and keeps what was saved before", async () => {
    const control = controlledSend();
    const onSaved = vi.fn<(row: Row, result: Answer) => void>();
    const run = saveOneAfterAnother(rows, 10, control.send, onSaved);
    await microtasks();

    const first = answer(true, 11);
    control.settle(0).resolve(first);
    await microtasks();

    const refused = new Error("version refused");
    control.settle(1).reject(refused);
    const result: SaveRun<Row> = await run;
    await microtasks();

    expect(control.calls).toHaveLength(2);
    expect(result).toEqual({
      changed: 1,
      failed: { error: refused, row: rows[1] },
    });
    expect(result.failed?.error).toBe(refused);
    expect(result.failed?.row).toBe(rows[1]);
    expect(onSaved.mock.calls).toEqual([[rows[0], first]]);
  });

  it("stops at the first row when it fails", async () => {
    const refused = new Error("refused");
    const send = vi.fn((_row: Row, _version: number) =>
      Promise.reject<Answer>(refused)
    );
    const onSaved = vi.fn();

    const result = await saveOneAfterAnother(rows, 1, send, onSaved);

    expect(send).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(result).toEqual({
      changed: 0,
      failed: { error: refused, row: rows[0] },
    });
  });

  it("sends nothing for an empty list of rows", async () => {
    const send = vi.fn((_row: Row, _version: number) =>
      Promise.resolve(answer(true, 2))
    );
    const onSaved = vi.fn();

    const result = await saveOneAfterAnother([], 1, send, onSaved);

    expect(result).toEqual({ changed: 0, failed: null });
    expect(send).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
