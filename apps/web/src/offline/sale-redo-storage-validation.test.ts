import { describe, expect, it } from "vitest";
import type { NamespaceKey } from "./namespace";
import {
  finishSaleRedo,
  readSaleRedos,
  SALE_REDO_KEY_PREFIX,
  startSaleRedo,
} from "./sale-redo-storage";

const KEY = "0199c2d0-0000-7000-8000-00000000b001" as NamespaceKey;
const AT = "2026-11-02T10:00:00.000Z";
const AT_2 = "2026-11-02T10:05:00.000Z";

function memory(initial?: unknown) {
  const map = new Map<string, string>();
  if (initial !== undefined) {
    map.set(`${SALE_REDO_KEY_PREFIX}${KEY}`, JSON.stringify(initial));
  }
  return Object.assign(map, {
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  });
}

const ok = {
  redoneCommandId: null,
  refusedCommandId: "refused-ok",
  startedAt: AT,
};

describe("which stored links are read back", () => {
  it("keeps an id of 64 characters and drops one of 65 or none", () => {
    const sixtyFour = "a".repeat(64);
    const storage = memory([
      { redoneCommandId: null, refusedCommandId: sixtyFour, startedAt: AT },
      {
        redoneCommandId: null,
        refusedCommandId: "a".repeat(65),
        startedAt: AT,
      },
      { redoneCommandId: null, refusedCommandId: "", startedAt: AT },
      {
        redoneCommandId: null,
        refusedCommandId: "x",
        startedAt: "b".repeat(65),
      },
      { redoneCommandId: null, refusedCommandId: "y", startedAt: "" },
      { redoneCommandId: "", refusedCommandId: "z", startedAt: AT },
      { redoneCommandId: "c".repeat(65), refusedCommandId: "w", startedAt: AT },
    ]);
    expect(
      readSaleRedos(storage, KEY).map((redo) => redo.refusedCommandId)
    ).toEqual([sixtyFour]);
  });

  it("drops a link whose ids are not text, and keeps the good ones around it", () => {
    const storage = memory([
      { redoneCommandId: null, refusedCommandId: 7, startedAt: AT },
      { redoneCommandId: null, refusedCommandId: "n", startedAt: 7 },
      { redoneCommandId: 7, refusedCommandId: "m", startedAt: AT },
      { redoneCommandId: null, refusedCommandId: null, startedAt: AT },
      { redoneCommandId: null, refusedCommandId: "k", startedAt: null },
      ok,
    ]);
    expect(readSaleRedos(storage, KEY)).toEqual([ok]);
  });

  it("drops entries that are not objects, and keeps the good ones around them", () => {
    const storage = memory([null, "text", 5, ok, [ok]]);
    expect(readSaleRedos(storage, KEY)).toEqual([ok]);
  });

  it("drops a link that lacks one of the two required ids", () => {
    const storage = memory([
      { redoneCommandId: null, refusedCommandId: "only-refused" },
      { redoneCommandId: null, startedAt: AT },
      ok,
    ]);
    expect(readSaleRedos(storage, KEY)).toEqual([ok]);
  });
});

describe("opening and finishing a link", () => {
  it("finishes only the draft that began at that moment, not the other open redo", () => {
    const storage = memory();
    startSaleRedo(storage, KEY, "refused-a", AT);
    startSaleRedo(storage, KEY, "refused-b", AT_2);

    expect(finishSaleRedo(storage, KEY, AT, "new-sale")).toBe(true);

    expect(readSaleRedos(storage, KEY)).toEqual([
      {
        redoneCommandId: "new-sale",
        refusedCommandId: "refused-a",
        startedAt: AT,
      },
      { redoneCommandId: null, refusedCommandId: "refused-b", startedAt: AT_2 },
    ]);
  });
});
