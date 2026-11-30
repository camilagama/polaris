import { describe, expect, it } from "vitest";
import { addDays } from "./home-model";
import {
  RHYTHM_WEEKS,
  type RhythmDay,
  rhythmStart,
  rhythmView,
  weekdayOf,
} from "./home-rhythm-model";

// Sunday: the 13 weeks the weekday mean reads start on Sunday `02/08/2026`
const TODAY = "2026-10-25";

const MONDAY = 1;
const TUESDAY = 2;
const THURSDAY = 4;

function daysWith(values: Record<string, [string, number]>): RhythmDay[] {
  const days: RhythmDay[] = [];
  for (let date = rhythmStart(TODAY); date <= TODAY; date = addDays(date, 1)) {
    const [netSales, salesCount] = values[date] ?? ["0.00", 0];
    days.push({ date, netSales, salesCount });
  }
  return days;
}

function byWeekday(
  amountOf: (weekday: number) => string | null
): Record<string, [string, number]> {
  const values: Record<string, [string, number]> = {};
  for (let date = rhythmStart(TODAY); date <= TODAY; date = addDays(date, 1)) {
    const amount = amountOf(weekdayOf(date));
    if (amount !== null) {
      values[date] = [amount, 1];
    }
  }
  return values;
}

describe("the edges of the rhythm map", () => {
  it("with exactly four days that sold the levels are the real quartiles; with three they are quarters of the best day", () => {
    const four = rhythmView(
      daysWith({
        "2026-10-02": ["10.00", 1],
        "2026-10-05": ["20.00", 1],
        "2026-10-08": ["30.00", 1],
        "2026-10-12": ["40.00", 1],
      }),
      RHYTHM_WEEKS
    );
    expect(four.thresholds).toEqual(["20.00", "30.00", "40.00"]);
    const levelOf = (date: string) =>
      four.cells.find((cell) => cell.date === date)?.level;
    expect(levelOf("2026-10-02")).toBe(1);
    expect(levelOf("2026-10-05")).toBe(1);
    expect(levelOf("2026-10-08")).toBe(2);
    expect(levelOf("2026-10-12")).toBe(3);

    const three = rhythmView(
      daysWith({
        "2026-10-02": ["10.00", 1],
        "2026-10-05": ["20.00", 1],
        "2026-10-08": ["30.00", 1],
      }),
      RHYTHM_WEEKS
    );
    expect(three.thresholds).toEqual(["7.50", "15.00", "22.50"]);
  });

  it("the best weekday is the one with the highest mean, not the last weekday with a positive mean", () => {
    const view = rhythmView(
      daysWith(
        byWeekday((weekday) => {
          if (weekday === TUESDAY) {
            return "50.00";
          }
          return weekday === 0 ? null : "10.00";
        })
      ),
      RHYTHM_WEEKS
    );
    expect(view.weekdays.means[TUESDAY]).toBe("50.00");
    expect(view.weekdays.means[6]).toBe("10.00");
    expect(view.weekdays.best).toBe(TUESDAY);
  });

  it("on a tie of means the best weekday is the first one in the week order (Monday over Thursday)", () => {
    const view = rhythmView(
      daysWith(
        byWeekday((weekday) =>
          weekday === MONDAY || weekday === THURSDAY ? "40.00" : null
        )
      ),
      RHYTHM_WEEKS
    );
    expect(view.weekdays.means[MONDAY]).toBe("40.00");
    expect(view.weekdays.means[THURSDAY]).toBe("40.00");
    expect(view.weekdays.best).toBe(MONDAY);
  });
});
