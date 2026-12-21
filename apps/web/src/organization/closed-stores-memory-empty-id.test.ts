import { describe, expect, it } from "vitest";
import { CLOSED_STORES_KEY, readClosedStores } from "./closed-stores-memory";

function storageWith(raw: string) {
  return {
    getItem: (key: string) => (key === CLOSED_STORES_KEY ? raw : null),
    removeItem: () => undefined,
    setItem: () => undefined,
  };
}

describe("lojas encerradas lembradas pelo navegador", () => {
  it("descarta a entrada sem id, mesmo com nome", () => {
    const stored = JSON.stringify([
      { id: "", name: "Sem id" },
      { id: "a", name: "Doce Mel" },
    ]);
    expect(readClosedStores(storageWith(stored))).toEqual([
      { id: "a", name: "Doce Mel" },
    ]);
  });
});
