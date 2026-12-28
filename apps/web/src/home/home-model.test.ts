import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  attentionLines,
  checklistLink,
  checklistNext,
  copyLine,
  copyStanding,
  endedInPastMonth,
  FOCUS_REFRESH_MS,
  goalDaysLeftText,
  goalPeriodShort,
  goalProjection,
  homePeriods,
  homeReads,
  homeUpdatedLines,
  monthTitle,
  msUntilNextMidnight,
  newSaleOfflineText,
  noCopyText,
  offlineGoal,
  orderGoalsByProximity,
  pastGoalSummary,
  periodShort,
  pickGoal,
  shouldRefreshOnReturn,
  storeToday,
  sumNetSales,
  utcDate,
} from "./home-model";

const UPDATED_LINE_SHAPE =
  /^[A-Za-zÀ-ú-]+, \d{1,2} de [a-zç]+ · atualizado às\u00a0\d{2}:\d{2}$/;

type Daily = { date: string; netSales: string; salesCount: number }[];

/** Every day from `from` to `to`, with the amount and count of `pick` (zero when it gives nothing). */
function series(
  from: string,
  to: string,
  pick: (date: string) => [string, number] | undefined = () => undefined
): Daily {
  const days: Daily = [];
  for (
    let day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day = new Date(day.getTime() + 86_400_000)
  ) {
    const date = day.toISOString().slice(0, 10);
    const [netSales, salesCount] = pick(date) ?? ["0.00", 0];
    days.push({ date, netSales, salesCount });
  }
  return days;
}

describe("homePeriods (§ 2.4)", () => {
  it("reads the whole month in A and, in B, the previous month up to the eve of the 1st", () => {
    expect(homePeriods("2026-10-23")).toEqual({
      before: { from: "2026-09-01", to: "2026-09-30" },
      month: { from: "2026-10-01", to: "2026-10-31" },
    });
  });

  it("starts B 29 days before today when that is before the previous month (30 days on 1 March)", () => {
    expect(homePeriods("2027-03-01")).toEqual({
      before: { from: "2027-01-31", to: "2027-02-28" },
      month: { from: "2027-03-01", to: "2027-03-31" },
    });
    expect(homePeriods("2028-03-01").before).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
  });

  it("turns the year: on 1 January B starts on 1 December of the year before", () => {
    expect(homePeriods("2027-01-01")).toEqual({
      before: { from: "2026-12-01", to: "2026-12-31" },
      month: { from: "2027-01-01", to: "2027-01-31" },
    });
  });

  it("changes both periods when the month turns (31/10 to 01/11)", () => {
    expect(homePeriods("2026-10-31").month).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(homePeriods("2026-11-01")).toEqual({
      before: { from: "2026-10-01", to: "2026-10-31" },
      month: { from: "2026-11-01", to: "2026-11-30" },
    });
  });

  it("knows February of 28 (2027) and of 29 days (2028)", () => {
    expect(homePeriods("2027-02-10").month.to).toBe("2027-02-28");
    expect(homePeriods("2028-02-10").month.to).toBe("2028-02-29");
  });
});

describe("the store's today and the turn of the day (§ 5.1)", () => {
  // 03:30 UTC is still the day before in Brasília (−3), Manaus (−4) and Rio Branco (−5)
  const nearMidnightUtc = Date.parse("2026-10-24T03:30:00.000Z");

  it("takes today from the server's clock in the store's zone, not from the device", () => {
    expect(storeToday("2026-10-24T02:59:00.000Z", "America/Sao_Paulo")).toBe(
      "2026-10-23"
    );
    expect(storeToday("2026-10-24T03:00:00.000Z", "America/Sao_Paulo")).toBe(
      "2026-10-24"
    );
    expect(storeToday("2026-10-24T03:30:00.000Z", "America/Manaus")).toBe(
      "2026-10-23"
    );
    expect(storeToday("2026-10-24T04:59:00.000Z", "America/Rio_Branco")).toBe(
      "2026-10-23"
    );
    expect(storeToday("2026-10-24T05:00:00.000Z", "America/Rio_Branco")).toBe(
      "2026-10-24"
    );
  });

  it("waits until the next midnight of the store's zone, plus a second", () => {
    const second = 1000;
    // Brasília is already at 00:30 of the 24th: the next midnight is 23 h 30 away
    expect(msUntilNextMidnight(nearMidnightUtc, "America/Sao_Paulo")).toBe(
      (23 * 60 + 30) * 60 * second + second
    );
    // Manaus is at 23:30 of the 23rd: half an hour
    expect(msUntilNextMidnight(nearMidnightUtc, "America/Manaus")).toBe(
      30 * 60 * second + second
    );
    // Rio Branco is at 22:30 of the 23rd: an hour and a half
    expect(msUntilNextMidnight(nearMidnightUtc, "America/Rio_Branco")).toBe(
      90 * 60 * second + second
    );
  });

  it("from 23:59 the next read is in the new day", () => {
    const at2359 = Date.parse("2026-10-24T02:59:00.000Z");
    const wait = msUntilNextMidnight(at2359, "America/Sao_Paulo");
    expect(wait).toBe(61_000);
    expect(
      storeToday(new Date(at2359 + wait).toISOString(), "America/Sao_Paulo")
    ).toBe("2026-10-24");
  });

  it("re-reads on return at most once every 5 min", () => {
    expect(FOCUS_REFRESH_MS).toBe(300_000);
    expect(shouldRefreshOnReturn(0, 30_000)).toBe(false);
    expect(shouldRefreshOnReturn(0, 299_999)).toBe(false);
    expect(shouldRefreshOnReturn(0, 300_000)).toBe(true);
    expect(shouldRefreshOnReturn(1_000_000, 1_000_000 + 600_000)).toBe(true);
  });
});

describe("homeUpdatedLines, the long writing: the store's day and the time of the read", () => {
  it("writes the store's day and hour, not the device's, for the same instant", () => {
    const instant = "2026-10-23T02:30:00.000Z";
    expect(homeUpdatedLines(instant, "America/Sao_Paulo")?.long).toBe(
      "Quinta-feira, 22 de outubro · atualizado às\u00a023:30"
    );
    expect(homeUpdatedLines(instant, "Pacific/Kiritimati")?.long).toBe(
      "Sexta-feira, 23 de outubro · atualizado às\u00a016:30"
    );
    expect(homeUpdatedLines(instant, "Pacific/Pago_Pago")?.long).toBe(
      "Quinta-feira, 22 de outubro · atualizado às\u00a015:30"
    );
  });

  it("writes the day without a leading zero and the hour with one", () => {
    expect(
      homeUpdatedLines("2026-03-05T12:05:00.000Z", "America/Sao_Paulo")?.long
    ).toBe("Quinta-feira, 5 de março · atualizado às\u00a009:05");
  });

  it("capitalizes the weekday and keeps the month lowercase", () => {
    expect(
      homeUpdatedLines("2026-03-08T15:00:00.000Z", "America/Sao_Paulo")?.long
    ).toBe("Domingo, 8 de março · atualizado às\u00a012:00");
    expect(
      homeUpdatedLines("2026-12-14T15:45:00.000Z", "America/Sao_Paulo")?.long
    ).toBe("Segunda-feira, 14 de dezembro · atualizado às\u00a012:45");
  });

  it("writes no line for an instant that is not a date, and does not throw without a zone", () => {
    expect(homeUpdatedLines("não é data", "America/Sao_Paulo")).toBeNull();
    expect(homeUpdatedLines("não é data", null)).toBeNull();
    expect(() =>
      homeUpdatedLines("2026-10-23T12:00:00.000Z", null)
    ).not.toThrow();
    expect(homeUpdatedLines("2026-10-23T12:00:00.000Z", null)?.long).toMatch(
      UPDATED_LINE_SHAPE
    );
  });
});

describe("the chart's totals come from the series of the period (AC-17)", () => {
  const month = series("2026-10-01", "2026-10-31", (date) => {
    if (date === "2026-10-02") {
      return ["25.50", 2];
    }
    return date === "2026-10-23" ? ["100.10", 3] : undefined;
  });

  it("the series adds up to the month's figure", () => {
    expect(sumNetSales(month)).toBe("125.60");
  });
});

describe("monthTitle (AC-6)", () => {
  it("names the month, never 'até hoje'", () => {
    expect(monthTitle("2026-10-23")).toBe("Outubro");
    expect(monthTitle("2027-03-01")).toBe("Março");
  });
});

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: {
      percent: "40.0",
      periodEnded: false,
      reached: false,
      value: "400.00",
    },
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "1000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

const progressOf = (percent: string, reached = false) => ({
  percent,
  periodEnded: false,
  reached,
  value: "1.00",
});
const goalId = (n: number) => `0199c2d0-0000-7000-8000-00000000010${n}`;

describe("orderGoalsByProximity (AC-C2.1, AC-C2.2)", () => {
  it("opens the goal nearest to being reached and goes down by percent", () => {
    const ordered = orderGoalsByProximity([
      goal({ id: goalId(1), progress: progressOf("20.0") }),
      goal({ id: goalId(2), progress: progressOf("85.0") }),
      goal({ id: goalId(3), progress: progressOf("60.0") }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      goalId(2),
      goalId(3),
      goalId(1),
    ]);
  });

  it("puts the reached goals after the ones not reached, whatever their percent", () => {
    const ordered = orderGoalsByProximity([
      goal({ id: goalId(1), progress: progressOf("130.0", true) }),
      goal({ id: goalId(2), progress: progressOf("5.0") }),
      goal({ id: goalId(3), progress: progressOf("100.0", true) }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      goalId(2),
      goalId(1),
      goalId(3),
    ]);
  });

  it("reads 100.0 and 99.9 by the number, not by the text", () => {
    const ordered = orderGoalsByProximity([
      goal({ id: goalId(1), progress: progressOf("99.9") }),
      goal({ id: goalId(2), progress: progressOf("100.0") }),
      goal({ id: goalId(3), progress: progressOf("9.9") }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      goalId(2),
      goalId(1),
      goalId(3),
    ]);
  });

  it("breaks a tie by the end of the period, then the start", () => {
    const ordered = orderGoalsByProximity([
      goal({
        endsOn: "2026-12-31",
        id: goalId(1),
        progress: progressOf("50.0"),
      }),
      goal({
        endsOn: "2026-10-31",
        id: goalId(2),
        progress: progressOf("50.0"),
      }),
      goal({
        endsOn: "2026-10-31",
        id: goalId(3),
        progress: progressOf("50.0"),
        startsOn: "2026-10-15",
      }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      goalId(2),
      goalId(3),
      goalId(1),
    ]);
  });

  it("puts a goal the plan paused after the measured ones that are not reached, and does not touch the input", () => {
    const input = [
      goal({ id: goalId(1), paused: true, progress: null }),
      goal({ id: goalId(2), progress: progressOf("0.0") }),
    ];
    expect(orderGoalsByProximity(input).map((entry) => entry.id)).toEqual([
      goalId(2),
      goalId(1),
    ]);
    expect(input[0]?.id).toBe(goalId(1));
  });

  it("puts a paused goal before the reached ones and after the measured ones", () => {
    const ordered = orderGoalsByProximity([
      goal({ id: goalId(1), progress: progressOf("120.0", true) }),
      goal({ id: goalId(2), paused: true, progress: null }),
      goal({ id: goalId(3), progress: progressOf("3.0") }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      goalId(3),
      goalId(2),
      goalId(1),
    ]);
  });

  it("is the goal pickGoal opens, with the others counted", () => {
    const view = pickGoal(
      [
        goal({ id: goalId(1), progress: progressOf("20.0") }),
        goal({ id: goalId(2), progress: progressOf("85.0") }),
        goal({ id: goalId(3), progress: progressOf("60.0") }),
      ],
      "2026-10-23",
      "America/Sao_Paulo"
    );
    expect(view).toMatchObject({ kind: "active", others: 2 });
    expect(view.kind === "active" && view.goal.id).toBe(goalId(2));
  });
});

describe("pickGoal (AC-10, AC-11, § 5.3)", () => {
  const zone = "America/Sao_Paulo";

  it("with the same percent, shows the active goal that ends first, with how many others", () => {
    const view = pickGoal(
      [
        goal({
          endsOn: "2026-12-31",
          id: "0199c2d0-0000-7000-8000-000000000002",
        }),
        goal({ endsOn: "2026-10-31" }),
      ],
      "2026-10-23",
      zone
    );
    expect(view).toMatchObject({ kind: "active", others: 1 });
    expect(view.kind === "active" && view.goal.endsOn).toBe("2026-10-31");
  });

  it("with none active, of those settled in the last 7 days of the store the one whose period ends last, never a cancelled one", () => {
    const settled = goal({
      achievedValue: "1200.00",
      endsOn: "2026-09-30",
      settledAt: "2026-10-01T03:10:00.000Z",
      startsOn: "2026-09-01",
      status: "completed",
    });
    const cancelled = goal({
      settledAt: null,
      status: "cancelled",
      updatedAt: "2026-10-05T12:00:00.000Z",
    });
    // settled on `01/10` of the store: shown from `01/10` to `07/10`, seven days, and gone on the eighth
    expect(pickGoal([settled, cancelled], "2026-10-07", zone)).toMatchObject({
      kind: "settled",
    });
    expect(pickGoal([settled, cancelled], "2026-10-08", zone)).toEqual({
      kind: "none",
    });
    expect(pickGoal([cancelled], "2026-10-08", zone)).toEqual({ kind: "none" });
  });

  it("with no goal, none: the card offers 'Definir meta'", () => {
    expect(pickGoal([], "2026-10-23", zone)).toEqual({ kind: "none" });
  });

  it("writes the period of a goal the short way", () => {
    expect(goalPeriodShort(goal({}))).toBe("1 a 31/10");
  });

  it("writes a period inside a month as '1 a 31/10', across two as '26/09 a 25/10', and one day as '25/10'", () => {
    expect(periodShort("2026-10-17", "2026-10-23")).toBe("17 a 23/10");
    expect(periodShort("2026-09-26", "2026-10-25")).toBe("26/09 a 25/10");
    expect(periodShort("2026-10-25", "2026-10-25")).toBe("25/10");
  });

  it("writes the year on both ends when the range crosses a year or ends outside this year", () => {
    expect(periodShort("2025-11-05", "2026-11-05")).toBe(
      "05/11/2025 a 05/11/2026"
    );
    expect(periodShort("2026-01-01", "2026-11-05", "2026")).toBe(
      "01/01 a 05/11"
    );
    expect(periodShort("2025-12-01", "2025-12-31", "2026")).toBe(
      "1 a 31/12/2025"
    );
    expect(periodShort("2025-11-05", "2025-11-05", "2026")).toBe("05/11/2025");
  });

  it("keeps the year on both ends of a range that ends before this year or that crosses into it, given this year", () => {
    expect(periodShort("2025-11-05", "2025-12-05", "2026")).toBe(
      "05/11/2025 a 05/12/2025"
    );
    expect(periodShort("2025-11-05", "2026-11-05", "2026")).toBe(
      "05/11/2025 a 05/11/2026"
    );
  });
});

describe("attentionLines (AC-12 to AC-14)", () => {
  const nothing = {
    refused: 0,
    soldWithoutCost: 0,
    unknownCost: null,
    withoutStock: { count: 0, more: false },
  };

  it("is empty when nothing needs attention (the block then says so)", () => {
    expect(attentionLines(nothing)).toEqual([]);
  });

  it("keeps the order: this device, the unknown cost, the stock; at most three", () => {
    const lines = attentionLines({
      refused: 2,
      soldWithoutCost: 4,
      unknownCost: { count: 1, more: false },
      withoutStock: { count: 3, more: false },
    });
    expect(lines).toEqual([
      {
        href: "/attention",
        id: "device",
        next: null,
        text: "2 registros recusados neste aparelho",
      },
      {
        href: "/inventory?filtro=sem-custo",
        id: "unknown-cost",
        next: "Informe para as próximas vendas.",
        text: "1 variante sem custo",
      },
      {
        href: "/inventory?filtro=sem-saldo",
        id: "without-stock",
        next: null,
        text: "3 variantes sem saldo",
      },
    ]);
  });

  it("says '100 ou mais' past a page (AC-13)", () => {
    expect(
      attentionLines({
        ...nothing,
        withoutStock: { count: 100, more: true },
      })[0]?.text
    ).toBe("100 ou mais variantes sem saldo");
    expect(
      attentionLines({
        ...nothing,
        withoutStock: { count: 99, more: false },
      })[0]?.text
    ).toBe("99 variantes sem saldo");
    expect(
      attentionLines({
        ...nothing,
        withoutStock: { count: 100, more: false },
      })[0]?.text
    ).toBe("100 variantes sem saldo");
  });

  it("drops the unknown cost line without the list, with an empty list, or with no sale without cost (AC-14)", () => {
    const list = { count: 30, more: false };
    expect(
      attentionLines({ ...nothing, soldWithoutCost: 1, unknownCost: null })
    ).toEqual([]);
    expect(
      attentionLines({
        ...nothing,
        soldWithoutCost: 1,
        unknownCost: { count: 0, more: false },
      })
    ).toEqual([]);
    expect(
      attentionLines({ ...nothing, soldWithoutCost: 0, unknownCost: list })
    ).toEqual([]);
    expect(
      attentionLines({ ...nothing, soldWithoutCost: 1, unknownCost: list })[0]
        ?.id
    ).toBe("unknown-cost");
  });
});

describe("checklist (AC-22, § 5.4)", () => {
  const productId = "0199c2d0-0000-7000-8000-0000000000aa";

  it("asks for the first product, then for stock on that product, then for the sale", () => {
    // the step has its own two ways (Cadastrar à mão, Importar planilha): no button repeats them
    expect(checklistLink(checklistNext(null, false))).toBeNull();
    expect(checklistLink(checklistNext(productId, false))).toEqual({
      href: "/inventory?filtro=sem-saldo",
      label: "Dar entrada no estoque",
    });
    expect(checklistLink(checklistNext(productId, true))).toEqual({
      href: "/sales",
      label: "Fazer a 1ª venda",
    });
  });
});

describe("homeReads (§ 2.4)", () => {
  it("the owner reads every block", () => {
    expect(homeReads("owner")).toEqual({
      goals: true,
      inventory: true,
      report: true,
      sales: true,
      unknownCost: true,
    });
  });

  it("a role with no capability reads nothing, so no block is shown", () => {
    expect(homeReads("synthetic-viewer")).toEqual({
      goals: false,
      inventory: false,
      report: false,
      sales: false,
      unknownCost: false,
    });
  });
});

describe("copyStanding (§ 7.2, AC-31)", () => {
  const READ = "2026-10-15T15:00:00.000Z";
  const HOUR = 3_600_000;
  const at = (iso: string) => Date.parse(iso);

  it("a cópia de 23 h não está desatualizada e a de 25 h está", () => {
    expect(
      copyStanding(READ, READ, at(READ) + 23 * HOUR, "America/Sao_Paulo").stale
    ).toBe(false);
    expect(
      copyStanding(READ, READ, at(READ) + 25 * HOUR, "America/Sao_Paulo").stale
    ).toBe(true);
  });

  it("a idade conta da leitura confirmada mais antiga, não da leitura do mês", () => {
    const older = "2026-10-14T10:00:00.000Z";
    expect(
      copyStanding(older, READ, at(READ) + HOUR, "America/Sao_Paulo")
    ).toMatchObject({ stale: true });
  });

  it("um relógio do aparelho 1 h antes da leitura do servidor está errado: desatualizado e sem o Hoje", () => {
    expect(
      copyStanding(READ, READ, at(READ) - HOUR, "America/Sao_Paulo")
    ).toEqual({ stale: true, todayShown: false });
  });

  it("no mesmo dia da loja o Hoje aparece", () => {
    // 17:00 in São Paulo, two hours after a read at noon of the same day
    expect(
      copyStanding(
        READ,
        READ,
        at("2026-10-15T20:00:00.000Z"),
        "America/Sao_Paulo"
      ).todayShown
    ).toBe(true);
  });

  it.each([
    [
      "America/Sao_Paulo",
      "2026-10-16T02:59:00.000Z",
      "2026-10-16T03:00:00.000Z",
    ],
    [
      "America/Rio_Branco",
      "2026-10-16T04:59:00.000Z",
      "2026-10-16T05:00:00.000Z",
    ],
    ["America/Manaus", "2026-10-16T03:59:00.000Z", "2026-10-16T04:00:00.000Z"],
  ])(
    "em %s o Hoje some na meia-noite da loja, não na do UTC",
    (zone, beforeMidnight, afterMidnight) => {
      const read = "2026-10-15T20:00:00.000Z";
      expect(
        copyStanding(read, read, at(beforeMidnight), zone).todayShown
      ).toBe(true);
      expect(copyStanding(read, read, at(afterMidnight), zone).todayShown).toBe(
        false
      );
    }
  );
});

describe("copyStanding com o desvio do relógio do aparelho (§ 7.2)", () => {
  const ZONE = "America/Sao_Paulo";
  const SKEW = 6 * 60_000;
  const at = (iso: string) => Date.parse(iso);

  it("relógio 6 min atrás, ainda antes da meia-noite da loja: o Hoje da cópia fica", () => {
    // store: 23:58 (02:58Z); device: 23:52
    const read = "2026-10-15T20:00:00.000Z";
    const device = at("2026-10-16T02:52:00.000Z");
    expect(copyStanding(read, read, device, ZONE, SKEW).todayShown).toBe(true);
  });

  it("relógio 6 min atrás, já na meia-noite da loja: o Hoje da cópia some, que o aparelho ainda mostre o dia anterior", () => {
    // store: 00:03 of the next day (03:03Z); device: 23:57 of the day before
    const read = "2026-10-15T20:00:00.000Z";
    const device = at("2026-10-16T02:57:00.000Z");
    expect(copyStanding(read, read, device, ZONE).todayShown).toBe(true);
    expect(copyStanding(read, read, device, ZONE, SKEW).todayShown).toBe(false);
  });

  it("relógio 6 min atrás, leitura já no dia novo da loja: o Hoje da cópia aparece", () => {
    // read at 00:02 of the next day on the store; the device, 6 min behind, still says 23:58 of the day before
    const read = "2026-10-16T03:02:00.000Z";
    const device = at("2026-10-16T02:58:00.000Z");
    expect(copyStanding(read, read, device, ZONE).todayShown).toBe(false);
    expect(copyStanding(read, read, device, ZONE, SKEW)).toEqual({
      stale: false,
      todayShown: true,
    });
  });

  it("sem desvio guardado a cópia se comporta como antes (desvio 0)", () => {
    const read = "2026-10-15T20:00:00.000Z";
    for (const iso of [
      "2026-10-15T21:00:00.000Z",
      "2026-10-16T02:59:00.000Z",
      "2026-10-16T03:00:00.000Z",
      "2026-10-17T03:00:00.000Z",
      "2026-10-15T19:00:00.000Z",
    ]) {
      expect(copyStanding(read, read, at(iso), ZONE, 0)).toEqual(
        copyStanding(read, read, at(iso), ZONE)
      );
    }
  });

  it("um relógio do aparelho 1 h antes da leitura continua errado quando o desvio guardado não o explica", () => {
    const read = "2026-10-15T20:00:00.000Z";
    const device = at("2026-10-15T19:00:00.000Z");
    expect(copyStanding(read, read, device, ZONE, SKEW)).toEqual({
      stale: true,
      todayShown: false,
    });
  });

  it("aparelho 10 min atrás, rede caindo 2 min depois da leitura: a cópia vale, com o Hoje", () => {
    const skew = 10 * 60_000;
    const read = "2026-10-15T17:00:00.000Z";
    const device = at("2026-10-15T16:52:00.000Z");
    expect(copyStanding(read, read, device, ZONE, skew)).toEqual({
      stale: false,
      todayShown: true,
    });
    expect(copyStanding(read, read, device, ZONE)).toEqual({
      stale: true,
      todayShown: false,
    });
  });

  it("um relógio que o desvio guardado deixa mais de 5 min antes da leitura continua errado", () => {
    const read = "2026-10-15T17:00:00.000Z";
    const device = at("2026-10-15T16:40:00.000Z");
    expect(copyStanding(read, read, device, ZONE, 10 * 60_000)).toEqual({
      stale: true,
      todayShown: false,
    });
  });
});

describe("offlineGoal (§ 7.3)", () => {
  const zone = "America/Sao_Paulo";
  const active = (overrides: Partial<GoalReadModel> = {}) =>
    ({
      goal: goal({ endsOn: "2026-10-31", ...overrides }),
      kind: "active",
      others: 0,
    }) as const;

  it.each([
    ["na véspera do fim", "2026-10-30", false],
    ["no dia do fim", "2026-10-31", false],
    ["no dia seguinte ao fim", "2026-11-01", true],
  ])("meta ativa %s: ended = %s", (_label, today, ended) => {
    expect(offlineGoal(active(), today, zone)).toMatchObject({
      ended,
      kind: "active",
    });
  });

  it("meta pausada depois do fim fica como foi lida", () => {
    expect(offlineGoal(active({ paused: true }), "2026-11-05", zone)).toEqual({
      ended: false,
      goal: goal({ endsOn: "2026-10-31", paused: true }),
      kind: "active",
    });
  });

  it("sem cópia da meta, ela só vem com conexão", () => {
    expect(offlineGoal(null, "2026-10-15", zone)).toEqual({
      kind: "online-only",
    });
  });

  it("meta liquidada há 3 dias continua aparecendo, há 10 dias não", () => {
    const settled = goal({
      achievedValue: "1200.00",
      endsOn: "2026-09-30",
      settledAt: "2026-10-12T15:00:00.000Z",
      startsOn: "2026-09-01",
      status: "completed",
    });
    expect(
      offlineGoal({ goal: settled, kind: "settled" }, "2026-10-15", zone)
    ).toEqual({ currentMonth: "Outubro", goal: settled, kind: "settled" });
    expect(
      offlineGoal({ goal: settled, kind: "settled" }, "2026-10-22", zone)
    ).toEqual({ kind: "online-only" });
  });

  it("sem meta, a meta só vem com conexão", () => {
    expect(offlineGoal({ kind: "none" }, "2026-10-15", zone)).toEqual({
      kind: "online-only",
    });
  });
});

describe("copyLine (AC-28, AC-31)", () => {
  // 15:30 UTC is 12:30 in São Paulo
  const confirmed = "2026-10-14T15:30:00.000Z";

  it("says when the copy was confirmed, in the store's clock", () => {
    expect(copyLine(confirmed, "America/Sao_Paulo", false)).toBe(
      "Confirmado em 14/10, 12:30"
    );
  });

  it("adds that it may be out of date, and only then", () => {
    expect(copyLine(confirmed, "America/Sao_Paulo", true)).toBe(
      "Confirmado em 14/10, 12:30 · pode estar desatualizado"
    );
  });
});

describe("newSaleOfflineText (AC-30)", () => {
  it("com cópia, a linha da venda é a única que diz 'Sem conexão'", () => {
    expect(newSaleOfflineText(true, false)).toBe(
      "Sem conexão. A venda é enviada quando a conexão voltar."
    );
    expect(newSaleOfflineText(false, false)).toBe(
      "Sem conexão. Não dá para vender agora."
    );
  });

  it("sem cópia, a linha sob o título já diz 'Sem conexão' e a da venda não repete", () => {
    expect(newSaleOfflineText(true, true)).toBe(
      "A venda é enviada quando a conexão voltar."
    );
    expect(newSaleOfflineText(false, true)).toBeNull();
  });

  it("'Sem conexão' aparece uma vez só nos quatro casos, e cada frase continua verdadeira", () => {
    for (const canSell of [true, false]) {
      const withCopy = [
        copyLine("2026-10-14T15:30:00.000Z", "America/Sao_Paulo", false),
        newSaleOfflineText(canSell, false),
      ];
      const noCopy = [noCopyText(canSell), newSaleOfflineText(canSell, true)];
      for (const lines of [withCopy, noCopy]) {
        const said = lines.filter((line) => line?.includes("Sem conexão"));
        expect(said).toHaveLength(1);
      }
      expect(noCopyText(canSell).includes("vendas")).toBe(!canSell);
    }
  });
});

describe("noCopyText (sem conexão e sem cópia)", () => {
  it("diz uma vez por que os cartões estão sem número, e as vendas só quando o aparelho não pode vender", () => {
    expect(noCopyText(false)).toBe(
      "Sem conexão. Os números e as vendas voltam com a conexão."
    );
    expect(noCopyText(true)).toBe(
      "Sem conexão. Os números voltam com a conexão."
    );
  });
});

describe("goalDaysLeftText (v7 § 3 item 9)", () => {
  const period = { endsOn: "2026-10-31", startsOn: "2026-10-01" };

  it("counts the days after today up to the last one", () => {
    expect(goalDaysLeftText(period, "2026-10-25")).toBe("faltam 6 dias");
    expect(goalDaysLeftText(period, "2026-10-30")).toBe("falta 1 dia");
    expect(goalDaysLeftText(period, "2026-10-31")).toBe("último dia");
  });

  it("says nothing before the goal begins or after it ends", () => {
    expect(goalDaysLeftText(period, "2026-09-30")).toBeNull();
    expect(goalDaysLeftText(period, "2026-11-01")).toBeNull();
  });
});

describe("goalProjection (v7 § 3 item 9): only from what is known", () => {
  const today = "2026-10-25";
  // `18/10` to `24/10`, the 7 whole days before today: R$ 100,00 and 2 sales each, R$ 700,00 and 14 sales in all
  const month = series("2026-10-01", "2026-10-31", (date) =>
    date >= "2026-10-18" && date <= "2026-10-24" ? ["100.00", 2] : undefined
  );
  const before = series("2026-09-01", "2026-09-30");
  const known = { before, month };
  // R$ 1.500,00 by default: the rhythm (R$ 1.000,00 on the 31st) falls short of it
  const g = (overrides: Partial<GoalReadModel>) =>
    goal({ target: "1500.00", ...overrides });
  // the figure of the estimate that falls short of the target
  const shortValue = (
    projection: ReturnType<typeof goalProjection>
  ): string | undefined =>
    projection?.kind === "short" ? projection.value : undefined;

  it("adds the mean of the 7 days before today for each day left, in exact cents", () => {
    // 6 days left: 400,00 + 700,00 × 6 ÷ 7 = 400,00 + 600,00
    expect(goalProjection(g({}), known, today)).toEqual({
      kind: "short",
      on: "31/10",
      value: "R$ 1.000,00",
    });
  });

  it("rounds the share of the days left half-up, once, in cents", () => {
    const odd = series("2026-10-01", "2026-10-31", (date) =>
      date === "2026-10-24" ? ["0.01", 1] : undefined
    );
    // 0,01 × 6 ÷ 7 = 0,00857… → 0,01
    expect(
      shortValue(goalProjection(g({}), { before, month: odd }, today))
    ).toBe("R$ 400,01");
    // 0,01 × 3 ÷ 7 = 0,00428… → 0,00
    expect(
      shortValue(
        goalProjection(
          g({ endsOn: "2026-10-28" }),
          { before, month: odd },
          today
        )
      )
    ).toBe("R$ 400,00");
  });

  it("projects a number of sales in sales", () => {
    const count = g({
      kind: "sale_count",
      progress: {
        percent: "50.0",
        periodEnded: false,
        reached: false,
        value: "20",
      },
      target: "40",
    });
    // 20 + 14 × 6 ÷ 7 = 32
    expect(goalProjection(count, known, today)).toEqual({
      kind: "short",
      on: "31/10",
      value: "32 vendas",
    });
  });

  it("takes the days before the month from the series before it", () => {
    const early = series("2026-10-01", "2026-10-31");
    const september = series("2026-09-01", "2026-09-30", (date) =>
      date >= "2026-09-27" ? ["70.00", 1] : undefined
    );
    // on `03/10` the 7 days are `26/09` to `02/10`: 4 × 70,00 = 280,00; 28 days left → 280,00 × 28 ÷ 7 = 1.120,00
    expect(
      shortValue(
        goalProjection(
          g({ target: "2000.00" }),
          { before: september, month: early },
          "2026-10-03"
        )
      )
    ).toBe("R$ 1.520,00");
  });

  it("says nothing when the 7 days returned more than they sold, or when a value is not the server's", () => {
    const returns = series("2026-10-01", "2026-10-31", (date) =>
      date === "2026-10-20" ? ["-50.00", 0] : undefined
    );
    expect(goalProjection(g({}), { before, month: returns }, today)).toBeNull();
    const odd = {
      percent: "40.0",
      periodEnded: false,
      reached: false,
      value: "quatrocentos",
    };
    expect(goalProjection(g({ progress: odd }), known, today)).toBeNull();
    expect(
      goalProjection(g({ kind: "sale_count", progress: odd }), known, today)
    ).toBeNull();
  });

  it("says nothing for the estimated result: its rhythm needs the cost of every day", () => {
    expect(
      goalProjection(g({ kind: "operating_result" }), known, today)
    ).toBeNull();
  });

  it("says nothing without the daily series, or with a day of the 7 missing from it", () => {
    expect(
      goalProjection(g({}), { before: undefined, month }, today)
    ).toBeNull();
    expect(
      goalProjection(g({}), { before, month: undefined }, today)
    ).toBeNull();
    const gap = month.filter((day) => day.date !== "2026-10-20");
    expect(goalProjection(g({}), { before, month: gap }, today)).toBeNull();
  });

  it("says nothing for a goal paused, reached, not begun, on its last day or over", () => {
    const progress = {
      percent: "40.0",
      periodEnded: false,
      reached: false,
      value: "400.00",
    };
    expect(goalProjection(g({ paused: true }), known, today)).toBeNull();
    expect(
      goalProjection(
        g({ progress: { ...progress, reached: true } }),
        known,
        today
      )
    ).toBeNull();
    expect(
      goalProjection(
        g({ progress: { ...progress, periodEnded: true } }),
        known,
        today
      )
    ).toBeNull();
    expect(goalProjection(g({ progress: null }), known, today)).toBeNull();
    expect(
      goalProjection(g({ startsOn: "2026-10-26" }), known, today)
    ).toBeNull();
    expect(goalProjection(g({ endsOn: today }), known, today)).toBeNull();
  });

  it("says the day the rhythm crosses the target, from the daily total", () => {
    // 400,00 + 100,00 a day: 1.000,00 is crossed on the 6th day after today, `31/10`, the last one; 800,00 on the 4th
    expect(goalProjection(g({ target: "800.00" }), known, today)).toEqual({
      kind: "reaches",
      on: "29/10",
      onLastDay: false,
    });
  });

  it("says 'até' when the crossing is exactly on the last day of the goal", () => {
    expect(goalProjection(g({ target: "1000.00" }), known, today)).toEqual({
      kind: "reaches",
      on: "31/10",
      onLastDay: true,
    });
    // one cent more is not reached: it falls short, by exactly one cent
    expect(goalProjection(g({ target: "1000.01" }), known, today)).toEqual({
      kind: "short",
      on: "31/10",
      value: "R$ 1.000,00",
    });
  });

  it("crosses a number of sales target on the day the projected count gets there", () => {
    const count = g({
      kind: "sale_count",
      progress: {
        percent: "50.0",
        periodEnded: false,
        reached: false,
        value: "20",
      },
      target: "26",
    });
    // 20 + 2 a day: 26 on the 3rd day after today
    expect(goalProjection(count, known, today)).toEqual({
      kind: "reaches",
      on: "28/10",
      onLastDay: false,
    });
  });

  it("says there is nothing to estimate with no sale in the 7 days", () => {
    const quiet = series("2026-10-01", "2026-10-31");
    expect(goalProjection(g({}), { before, month: quiet }, today)).toEqual({
      kind: "no_sales",
    });
    expect(
      goalProjection(
        g({
          kind: "sale_count",
          progress: {
            percent: "50.0",
            periodEnded: false,
            reached: false,
            value: "20",
          },
          target: "40",
        }),
        { before, month: quiet },
        today
      )
    ).toEqual({ kind: "no_sales" });
  });
});

describe("a goal of a month already over (the Início of the next month)", () => {
  const zone = "America/Sao_Paulo";
  const october = goal({
    achievedValue: "166619.00",
    endsOn: "2026-10-31",
    settledAt: "2026-11-01T03:05:00.000Z",
    startsOn: "2026-10-01",
    status: "missed",
    target: "200000.00",
  });

  it.each([
    ["on the last day of the month", "2026-10-31", false],
    ["on the 1st of the next", "2026-11-01", true],
    ["on the 2nd, no goal of the month yet", "2026-11-02", true],
    ["a goal that ends in the current month", "2026-10-02", false],
  ])("endedInPastMonth, %s", (_label, today, past) => {
    expect(endedInPastMonth(october, today)).toBe(past);
  });

  it("says what the past month reached, with its name and whether it was met", () => {
    expect(pastGoalSummary(october)).toBe(
      "Outubro: R$ 166.619,00 de R$ 200.000,00 (não atingida)"
    );
    expect(pastGoalSummary({ ...october, status: "completed" })).toBe(
      "Outubro: R$ 166.619,00 de R$ 200.000,00 (atingida)"
    );
    expect(pastGoalSummary({ ...october, achievedValue: null })).toBe(
      "Outubro: meta não atingida"
    );
    expect(
      pastGoalSummary({
        ...october,
        achievedValue: "1200",
        kind: "sale_count",
        target: "1500",
      })
    ).toBe("Outubro: 1.200 de 1.500 (não atingida)");
  });

  it("a goal that did not cover the month says its period, not the month", () => {
    expect(pastGoalSummary({ ...october, startsOn: "2026-10-25" })).toBe(
      "25 a 31/10: R$ 166.619,00 de R$ 200.000,00 (não atingida)"
    );
  });

  it("the settled goal is still the one picked on the 2nd, and offline carries the month of today", () => {
    expect(pickGoal([october], "2026-11-02", zone)).toEqual({
      goal: october,
      kind: "settled",
    });
    expect(
      offlineGoal({ goal: october, kind: "settled" }, "2026-11-02", zone)
    ).toEqual({ currentMonth: "Novembro", goal: october, kind: "settled" });
    const thisMonth = goal({
      endsOn: "2026-11-01",
      settledAt: "2026-11-02T03:05:00.000Z",
      startsOn: "2026-11-01",
      status: "completed",
    });
    expect(
      offlineGoal({ goal: thisMonth, kind: "settled" }, "2026-11-02", zone)
    ).toEqual({ goal: thisMonth, kind: "settled" });
  });
});

describe("utcDate", () => {
  it("is midnight UTC of the calendar day", () => {
    expect(utcDate("2026-12-20").toISOString()).toBe(
      "2026-12-20T00:00:00.000Z"
    );
    expect(utcDate("2026-03-01").getUTCDay()).toBe(0);
  });
});
