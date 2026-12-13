import { describe, expect, it } from "vitest";
import { NO_REASON_TEXT, UNKNOWN_REASON_TEXT } from "./reason-text";

describe("reason texts", () => {
  it("keeps the text of a missing reason", () => {
    expect(NO_REASON_TEXT).toBe("Sem motivo informado");
  });

  it("keeps the text of a reason code the screen does not know", () => {
    expect(UNKNOWN_REASON_TEXT).toBe("Motivo desconhecido");
  });
});
