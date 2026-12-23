import { describe, expect, it } from "vitest";
import {
  brasiliaDay,
  brasiliaMomentText,
  brasiliaSecondsText,
  calendarDayText,
  cycleText,
  funnelCountAndShare,
  funnelCountText,
  grantValueText,
  lastDayText,
  minutesText,
  moneyText,
} from "./format";

const NONE = "—";

describe("a text that is not a date is shown as none", () => {
  it.each([
    ["the day", brasiliaDay],
    ["the moment", brasiliaMomentText],
    ["the moment to the second", brasiliaSecondsText],
  ])("says %s of it as a dash", (_, text) => {
    expect(text("ontem")).toBe(NONE);
  });

  it.each(["2026-01-02T00:00:00Z", "dia 2026-01-02"])(
    "takes “%s” as no calendar day",
    (day) => {
      expect(calendarDayText(day)).toBe(NONE);
    }
  );
});

describe("the edges of the day in Brasília", () => {
  it("says an access that ends at midnight covers the day before", () => {
    expect(lastDayText("2026-11-01T03:00:00.000Z")).toBe("31/10/2026");
  });

  it("writes midnight as 00, never 24, to the second", () => {
    expect(brasiliaSecondsText("2026-11-01T03:00:05.000Z")).toBe(
      "01/11/2026 00:00:05"
    );
  });
});

describe("a zero the server sent is a number, not a missing one", () => {
  it("shows a funnel count of 0", () => {
    expect(funnelCountText({ reason: null, value: 0 })).toBe("0");
  });

  it("shows a count of 0 with its share", () => {
    expect(
      funnelCountAndShare(
        { reason: null, value: 0 },
        { reason: null, value: 0 }
      )
    ).toBe("0 (0%)");
  });

  it("shows a share of 0 next to its count", () => {
    expect(
      funnelCountAndShare(
        { reason: null, value: 5 },
        { reason: null, value: 0 }
      )
    ).toBe("5 (0%)");
  });

  it("shows a grant limit of 0", () => {
    expect(grantValueText(0, null)).toBe("0");
  });

  it("shows a flag that is off as off", () => {
    expect(grantValueText(null, false)).toBe("Desligado");
  });

  it("keeps the 0 before the comma of an amount under one real", () => {
    expect(moneyText("0.50")).toBe("R$ 0,50");
  });
});

describe("counted words", () => {
  it("names a cycle without a name of its own in months", () => {
    expect(cycleText(3)).toBe("3 meses");
  });

  it("never asks the operator to wait 0 minutes", () => {
    expect(minutesText(0)).toBe("1 minuto");
  });
});
