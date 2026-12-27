import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { groupGoals } from "./goal-model";

const SAO_PAULO = "America/Sao_Paulo";
const SAME_READ = "2026-11-03T12:00:00.000Z";

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-09-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: null,
    settledAt: SAME_READ,
    startsOn: "2026-09-01",
    status: "missed",
    target: "1000.00",
    updatedAt: SAME_READ,
    version: 1,
    ...overrides,
  };
}

const cancelled = (overrides: Partial<GoalReadModel>) =>
  goal({ settledAt: null, status: "cancelled", ...overrides });

const settledIds = (goals: GoalReadModel[], timezone = SAO_PAULO) =>
  groupGoals(goals, timezone).settled.map(({ id }) => id);

/** The same goals as given and the other way round: the order of the read does not decide. */
const bothWays = (goals: GoalReadModel[], timezone = SAO_PAULO) => [
  settledIds(goals, timezone),
  settledIds([...goals].reverse(), timezone),
];

describe("groupGoals: as encerradas na ordem das datas que mostram", () => {
  it("duas não atingidas fechadas na mesma leitura saem da que acabou por último para a mais antiga", () => {
    const september = goal({ endsOn: "2026-09-30", id: "a-setembro" });
    const october = goal({ endsOn: "2026-10-31", id: "b-outubro" });

    expect(bothWays([september, october])).toEqual([
      ["b-outubro", "a-setembro"],
      ["b-outubro", "a-setembro"],
    ]);
  });

  it("a data escrita vale mais que o momento do fechamento, na atingida e na não atingida", () => {
    const readLate = goal({
      endsOn: "2026-09-30",
      id: "setembro",
      settledAt: "2026-11-20T12:00:00.000Z",
    });
    const reached = goal({
      endsOn: "2026-10-31",
      id: "outubro",
      settledAt: "2026-10-12T12:00:00.000Z",
      status: "completed",
    });

    expect(bothWays([readLate, reached])).toEqual([
      ["outubro", "setembro"],
      ["outubro", "setembro"],
    ]);
  });

  it("a cancelada entra pela data do cancelamento, não pelo fim do período dela", () => {
    const missed = goal({
      endsOn: "2026-09-30",
      id: "setembro",
      settledAt: "2026-10-20T12:00:00.000Z",
    });
    const stopped = cancelled({
      endsOn: "2026-12-31",
      id: "cancelada-em-15-10",
      updatedAt: "2026-10-15T12:00:00.000Z",
    });
    const october = goal({ endsOn: "2026-10-31", id: "outubro" });

    expect(bothWays([missed, stopped, october])).toEqual([
      ["outubro", "cancelada-em-15-10", "setembro"],
      ["outubro", "cancelada-em-15-10", "setembro"],
    ]);
  });

  it("o dia do cancelamento é o do fuso da loja", () => {
    const missed = goal({ endsOn: "2026-10-31", id: "outubro" });
    // 23h do último dia de outubro em São Paulo, já novembro em UTC
    const stopped = cancelled({
      id: "cancelada",
      updatedAt: "2026-11-01T02:00:00.000Z",
    });

    // no mesmo dia da outra, desempata o momento: a não atingida foi fechada depois
    expect(bothWays([stopped, missed], SAO_PAULO)).toEqual([
      ["outubro", "cancelada"],
      ["outubro", "cancelada"],
    ]);
    expect(bothWays([stopped, missed], "UTC")).toEqual([
      ["cancelada", "outubro"],
      ["cancelada", "outubro"],
    ]);
  });

  it("na mesma data, a fechada ou cancelada por último vem primeiro; depois o id", () => {
    const earlier = goal({
      id: "a-antes",
      settledAt: "2026-11-01T12:00:00.000Z",
    });
    const later = goal({ id: "z-depois" });
    const stopped = cancelled({
      id: "m-cancelada",
      updatedAt: "2026-10-31T12:00:00.000Z",
    });
    const twin = goal({ id: "b-gemea" });
    const otherTwin = goal({ id: "c-gemea" });

    expect(bothWays([earlier, stopped, otherTwin, later, twin])).toEqual([
      ["b-gemea", "c-gemea", "z-depois", "a-antes", "m-cancelada"],
      ["b-gemea", "c-gemea", "z-depois", "a-antes", "m-cancelada"],
    ]);
  });
});
