import { describe, expect, it } from "vitest";
import { ATTEMPT_REUSED_TEXT } from "./attempt-reused-text";

describe("ATTEMPT_REUSED_TEXT", () => {
  it("tells the person the attempt was reused, that a new one is created and that they must confirm again", () => {
    expect(ATTEMPT_REUSED_TEXT).toBe(
      "Esta tentativa já tinha sido usada com outro conteúdo. Uma nova tentativa será criada automaticamente; revise e confirme de novo."
    );
  });
});
