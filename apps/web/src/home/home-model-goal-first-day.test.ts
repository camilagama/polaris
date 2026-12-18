import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { goalDaysLeftText, goalProjection } from "./home-model";

type Daily = { date: string; netSales: string; salesCount: number }[];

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
    target: "1500.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("a meta no seu primeiro dia", () => {
  it("diz quantos dias faltam no dia em que a meta começa, com o último dia contado", () => {
    const period = { endsOn: "2026-10-31", startsOn: "2026-10-01" };
    expect(goalDaysLeftText(period, "2026-10-01")).toBe("faltam 30 dias");
    expect(goalDaysLeftText(period, "2026-10-02")).toBe("faltam 29 dias");
    expect(goalDaysLeftText(period, "2026-09-30")).toBeNull();
  });

  it("projeta o ritmo no dia em que a meta começa, com os 7 dias anteriores de antes da meta", () => {
    const month = series("2026-10-01", "2026-10-31", (date) =>
      date >= "2026-10-18" && date <= "2026-10-24" ? ["100.00", 2] : undefined
    );
    const before = series("2026-09-01", "2026-09-30");
    expect(
      goalProjection(
        goal({ startsOn: "2026-10-25" }),
        { before, month },
        "2026-10-25"
      )
    ).toEqual({ kind: "short", on: "31/10", value: "R$ 1.000,00" });
    expect(
      goalProjection(
        goal({ startsOn: "2026-10-26" }),
        { before, month },
        "2026-10-25"
      )
    ).toBeNull();
  });

  it("projeta no primeiro dia do mês com o ritmo todo vindo dos 7 dias do mês anterior", () => {
    const month = series("2026-10-01", "2026-10-31");
    const before = series("2026-09-01", "2026-09-30", (date) =>
      date >= "2026-09-24"
        ? [date === "2026-09-24" ? "200.00" : "100.00", 2]
        : undefined
    );
    expect(
      goalProjection(
        goal({
          progress: {
            percent: "0.0",
            periodEnded: false,
            reached: false,
            value: "0.00",
          },
          target: "5000.00",
        }),
        { before, month },
        "2026-10-01"
      )
    ).toEqual({ kind: "short", on: "31/10", value: "R$ 3.428,57" });
  });
});
