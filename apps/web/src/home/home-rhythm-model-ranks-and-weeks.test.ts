import { describe, expect, it } from "vitest";
import { addDays } from "./home-model";
import {
  RHYTHM_WEEKS,
  type RhythmDay,
  rhythmStart,
  rhythmView,
} from "./home-rhythm-model";

// A Sunday: the 13 weeks the weekday mean reads start on a Sunday too
const TODAY = "2026-10-25";

function daysWith(values: Record<string, [string, number]>): RhythmDay[] {
  const days: RhythmDay[] = [];
  for (let date = rhythmStart(TODAY); date <= TODAY; date = addDays(date, 1)) {
    const [netSales, salesCount] = values[date] ?? ["0.00", 0];
    days.push({ date, netSales, salesCount });
  }
  return days;
}

describe("the levels of the rhythm map when the days that sold are not in order of value", () => {
  it("takes the quartile tops from the sorted values, by the rank of five days that sold", () => {
    const view = rhythmView(
      daysWith({
        "2026-09-07": ["50.00", 1],
        "2026-09-14": ["10.00", 1],
        "2026-09-21": ["40.00", 1],
        "2026-09-28": ["20.00", 1],
        "2026-10-05": ["30.00", 1],
      }),
      RHYTHM_WEEKS
    );

    expect(view.thresholds).toEqual(["20.00", "30.00", "40.00"]);
    const levelOf = (date: string) =>
      view.cells.find((cell) => cell.date === date)?.level;
    expect(levelOf("2026-09-14")).toBe(1);
    expect(levelOf("2026-09-28")).toBe(1);
    expect(levelOf("2026-10-05")).toBe(2);
    expect(levelOf("2026-09-21")).toBe(3);
    expect(levelOf("2026-09-07")).toBe(4);
  });
});

describe("the weeks with a sale, counted in the map and in the weekday window", () => {
  it("counts two days that sold on the Sunday and the Monday of one week as one week", () => {
    const view = rhythmView(
      daysWith({
        "2026-10-04": ["10.00", 1],
        "2026-10-05": ["10.00", 2],
      }),
      RHYTHM_WEEKS
    );

    expect(view.soldDays).toBe(2);
    expect(view.soldWeeks).toBe(1);
    expect(view.weekdays.soldDays).toBe(2);
    expect(view.weekdays.soldWeeks).toBe(1);
  });
});

describe("the mean by weekday", () => {
  it("is zero for a weekday that has no day in the window, and the best weekday is the one that sold most", () => {
    const view = rhythmView(
      [
        { date: "2026-10-23", netSales: "10.00", salesCount: 1 },
        { date: "2026-10-24", netSales: "20.00", salesCount: 1 },
        { date: "2026-10-25", netSales: "30.00", salesCount: 1 },
      ],
      RHYTHM_WEEKS
    );

    expect(view.weekdays.means).toEqual([
      "30.00",
      "0.00",
      "0.00",
      "0.00",
      "0.00",
      "10.00",
      "20.00",
    ]);
    expect(view.weekdays.best).toBe(0);
  });

  it("has no best weekday when no day sold", () => {
    const view = rhythmView(daysWith({}), RHYTHM_WEEKS);

    expect(view.weekdays.best).toBeNull();
    expect(view.weekdays.means).toEqual(
      Array.from({ length: 7 }, () => "0.00")
    );
  });
});
