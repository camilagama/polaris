import { describe, expect, it } from "vitest";
import { addDays } from "./home-model";
import {
  RHYTHM_WEEKS,
  type RhythmDay,
  rhythmInsight,
  rhythmStart,
  rhythmView,
} from "./home-rhythm-model";

// Sunday: the 13 weeks the weekday mean reads start on Sunday `02/08/2026`
const TODAY = "2026-10-25";

function viewWith(values: Record<string, [string, number]>) {
  const days: RhythmDay[] = [];
  for (let date = rhythmStart(TODAY); date <= TODAY; date = addDays(date, 1)) {
    const [netSales, salesCount] = values[date] ?? ["0.00", 0];
    days.push({ date, netSales, salesCount });
  }
  return rhythmView(days, RHYTHM_WEEKS);
}

function salesOn(dates: string[]): Record<string, [string, number]> {
  return Object.fromEntries(dates.map((date) => [date, ["100.00", 1]]));
}

describe("the edges of the weekday sentence", () => {
  const mondays = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19"];

  it("names the best weekday from exactly four weeks with a sale", () => {
    const four = viewWith(salesOn(mondays));
    expect(four.weekdays.soldWeeks).toBe(4);
    expect(rhythmInsight(four)).toEqual({
      kind: "weekday",
      text: "Segunda é o seu melhor dia da semana nas últimas 13 semanas: média de R$ 33,33.",
    });
  });

  it("waits with three weeks with a sale", () => {
    const three = viewWith(salesOn(mondays.slice(1)));
    expect(three.weekdays.soldWeeks).toBe(3);
    expect(rhythmInsight(three).kind).toBe("few");
  });

  it("counts the Sunday that opens the 13 weeks in the mean of the weekday", () => {
    const view = viewWith({ "2026-08-02": ["60.00", 1] });
    expect(view.weekdays.best).toBe(0);
    expect(view.weekdays.means[0]).toBe("4.62");
  });
});
