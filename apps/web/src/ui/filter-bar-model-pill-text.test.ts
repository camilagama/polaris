import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PENDING_TEXT, valueText } from "./filter-bar-model";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("o texto da pílula", () => {
  it("o filtro que ainda não tem valor diz Escolher", () => {
    expect(PENDING_TEXT).toBe("Escolher");
  });

  it("o ano do período se mede pelo dia da loja, não pelo do aparelho", () => {
    expect(
      valueText(
        {
          id: "periodo",
          label: "Período",
          today: "2025-06-15",
          type: "date-range",
        },
        { from: "2025-05-01", to: "2025-05-10" }
      )
    ).toBe("01/05 a 10/05");
  });
});
