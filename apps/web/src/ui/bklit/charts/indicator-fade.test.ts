import { describe, expect, it } from "vitest";
import {
  indicatorFadeGradientStops,
  resolveVerticalFadeSides,
} from "./indicator-fade";

describe("the line of the day read, as the charts of the app paint it", () => {
  it("fades out over the first and the last tenth of its height, and is solid between them", () => {
    expect(
      indicatorFadeGradientStops(resolveVerticalFadeSides("both"), 10)
    ).toEqual([
      { offset: "0%", opacity: 0 },
      { offset: "10%", opacity: 1 },
      { offset: "50%", opacity: 1 },
      { offset: "90%", opacity: 1 },
      { offset: "100%", opacity: 0 },
    ]);
  });
});
