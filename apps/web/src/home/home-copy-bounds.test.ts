import { describe, expect, it } from "vitest";
import type { PreferenceStorage } from "../lib/current-organization-model";
import { HOME_COPY_KEY_PREFIX } from "../lib/period-summary-cache";
import { readHomeCopy } from "./home-copy";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const KEY = `${HOME_COPY_KEY_PREFIX}${ORG}`;
const AT = "2026-10-15T14:00:00.000Z";

function storageWith(copy: unknown): PreferenceStorage {
  return {
    getItem: (key) => (key === KEY ? JSON.stringify(copy) : null),
    removeItem: () => undefined,
    setItem: () => undefined,
  };
}

describe("a meta guardada na cópia do Início que não é um objeto", () => {
  it("mantém a cópia quando a meta guardada é 'none'", () => {
    const copy = { before: null, goal: { at: AT, view: { kind: "none" } } };

    expect(readHomeCopy(storageWith(copy), ORG)).toEqual(copy);
  });

  it.each([
    ["null", null],
    ["um número", 5],
    ["um texto", "none"],
    ["uma lista", [{ kind: "none" }]],
    ["um booleano", true],
  ])("descarta a cópia cuja visão da meta é %s", (_label, view) => {
    expect(
      readHomeCopy(storageWith({ before: null, goal: { at: AT, view } }), ORG)
    ).toBeNull();
  });
});
