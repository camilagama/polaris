import { beforeEach, describe, expect, it } from "vitest";
import type { PreferenceStorage } from "../lib/current-organization-model";
import {
  DAILY_SALES_COPY_KEY_PREFIX,
  dailySalesMemory,
} from "../lib/period-summary-cache";
import { todaysRhythmCopy, writeRhythmCopy } from "./rhythm-copy";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ALLOWED = { offlineRuntimeEnabled: true, signingOut: false };
const TODAY = "2026-10-23";
const PERIOD = { from: "2026-09-28", to: "2026-09-30" };
const SERIES = {
  count: [0, 2, 1],
  from: "2026-09-28",
  net: ["0.00", "130.00", "12.50"],
};

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: PreferenceStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  return { storage, values };
}

describe("a série do mapa lida da cópia do aparelho numa página nova", () => {
  beforeEach(() => dailySalesMemory.clear());

  it("grava o dia da leitura junto da série", () => {
    const { storage, values } = memoryStorage();

    writeRhythmCopy(storage, ORG, SERIES, TODAY, ALLOWED);

    expect(
      JSON.parse(values.get(`${DAILY_SALES_COPY_KEY_PREFIX}${ORG}`) ?? "null")
    ).toEqual({ ...SERIES, readOn: TODAY });
  });

  it("sem a memória da página, a cópia lida no dia da loja vale como a série de hoje", () => {
    const { storage } = memoryStorage();
    writeRhythmCopy(storage, ORG, SERIES, TODAY, ALLOWED);
    dailySalesMemory.clear();

    expect(todaysRhythmCopy(storage, ORG, PERIOD, TODAY)).toEqual(SERIES);
  });

  it("sem a memória da página, a cópia de outro dia não vale: a série é lida de novo", () => {
    const { storage } = memoryStorage();
    writeRhythmCopy(storage, ORG, SERIES, TODAY, ALLOWED);
    dailySalesMemory.clear();

    expect(todaysRhythmCopy(storage, ORG, PERIOD, "2026-10-24")).toBeNull();
  });
});
