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

const GOAL = {
  achievedValue: null,
  endsOn: "2026-10-31",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  paused: false,
  progress: null,
  settledAt: null,
  startsOn: "2026-10-01",
  status: "active",
  target: "1000.00",
};

function keptView(view: unknown): PreferenceStorage {
  return storageWith({ before: null, goal: { at: AT, view } });
}

const INVALID_GOALS: [string, unknown][] = [
  ["ausente", undefined],
  ["null", null],
  ["um texto", "meta"],
  ["sem o alvo", { ...GOAL, target: undefined }],
  ["de status desconhecido", { ...GOAL, status: "paused" }],
];

describe("a visão da meta guardada na cópia do Início", () => {
  it.each([
    ["ativa", { goal: GOAL, kind: "active", others: 0 }],
    ["ativa com outras metas", { goal: GOAL, kind: "active", others: 3 }],
    [
      "encerrada",
      {
        goal: { ...GOAL, settledAt: AT, status: "completed" },
        kind: "settled",
      },
    ],
  ])("mantém a cópia quando a meta é %s e está inteira", (_label, view) => {
    const copy = { before: null, goal: { at: AT, view } };

    expect(readHomeCopy(storageWith(copy), ORG)).toEqual(copy);
  });

  it.each([["paused"], ["Active"], ["NONE"], [""], [null], [1]])(
    "descarta a cópia cuja visão tem o tipo %j",
    (kind) => {
      expect(readHomeCopy(keptView({ goal: GOAL, kind }), ORG)).toBeNull();
    }
  );

  it("descarta a cópia cuja visão não tem tipo", () => {
    expect(readHomeCopy(keptView({ goal: GOAL }), ORG)).toBeNull();
  });

  it.each([
    ["1.5", 1.5],
    ["-1", -1],
    ["o texto '1'", "1"],
    ["ausente", undefined],
    ["null", null],
  ])("descarta a meta ativa cujas outras metas são %s", (_label, others) => {
    expect(
      readHomeCopy(keptView({ goal: GOAL, kind: "active", others }), ORG)
    ).toBeNull();
  });

  it.each(INVALID_GOALS)("descarta a meta ativa %s", (_label, goal) => {
    expect(
      readHomeCopy(keptView({ goal, kind: "active", others: 0 }), ORG)
    ).toBeNull();
  });

  it.each(INVALID_GOALS)("descarta a meta encerrada %s", (_label, goal) => {
    expect(readHomeCopy(keptView({ goal, kind: "settled" }), ORG)).toBeNull();
  });
});
