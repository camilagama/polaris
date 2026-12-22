import { describe, expect, it } from "vitest";
import {
  SIGN_IN_AGAIN_OPENING,
  UNSENT_INPUT_WARNING,
} from "./session-ended-text";

describe("the words of the session-ended notice", () => {
  it("says that the page is about to leave once the button was tapped", () => {
    expect(SIGN_IN_AGAIN_OPENING).toBe("Abrindo a tela de entrada…");
  });

  it("warns that what was typed and not sent can be lost, and promises nothing", () => {
    expect(UNSENT_INPUT_WARNING).toBe(
      "O que você digitou e ainda não enviou pode se perder ao entrar de novo."
    );
  });
});
