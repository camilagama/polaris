import { describe, expect, it } from "vitest";
import {
  readSaleDraft,
  SALE_DRAFT_KEY_PREFIX,
  type SaleDraft,
  writeSaleDraft,
} from "./sale-draft-storage";
import { createBlankSaleForm } from "./sale-form-model";

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const SAO_PAULO = "America/Sao_Paulo";
const STARTED = "2026-11-10T15:00:00.000Z";
const NOW = new Date("2026-11-11T03:05:00.000Z");

function draft(updatedAt: string): SaleDraft {
  let next = 0;
  return {
    form: createBlankSaleForm(() => {
      next += 1;
      return `draft-${next}`;
    }),
    startedAt: STARTED,
    updatedAt,
  };
}

describe("a draft whose last change is in the future of the clock", () => {
  it("on another store day is expired and its key is removed from the storage", () => {
    const storage = memoryStorage();
    writeSaleDraft(storage, ORG, draft("2026-11-11T03:06:00.000Z"));
    expect(storage.data.has(`${SALE_DRAFT_KEY_PREFIX}${ORG}`)).toBe(true);

    expect(readSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({
      kind: "expired",
    });
    expect(storage.data.size).toBe(0);
  });

  it("is not read again by the next opening", () => {
    const storage = memoryStorage();
    writeSaleDraft(storage, ORG, draft("2026-11-11T03:06:00.000Z"));
    readSaleDraft(storage, ORG, NOW, SAO_PAULO);

    expect(readSaleDraft(storage, ORG, NOW, SAO_PAULO)).toEqual({
      kind: "none",
    });
  });
});
