import { describe, expect, it } from "vitest";
import {
  CLOSE_SECTION_TEXT,
  CLOSE_WARNINGS_INTRO,
  closeRefusal,
  queueNotice,
} from "./closure-model";

const failure = (code: string, status: number, reason?: string) => ({
  code,
  data: reason === undefined ? undefined : { reason },
  status,
});

describe("the sentences of the closure, word for word", () => {
  it("says what closing the store does and introduces the warnings", () => {
    expect(CLOSE_SECTION_TEXT).toBe(
      "Encerrar para de vez as vendas, o estoque e os cadastros desta loja. Você ainda pode baixar seus dados depois."
    );
    expect(CLOSE_WARNINGS_INTRO).toBe("Ao encerrar:");
  });

  it("says the name typed is not the store's, and that nothing was closed", () => {
    expect(
      closeRefusal(failure("BAD_REQUEST", 400, "closure_confirmation_mismatch"))
    ).toEqual({
      panelLink: false,
      text: "O nome digitado não é o nome da loja. Nada foi encerrado.",
    });
  });

  it("sends who tries to close a store already closed to the closed store", () => {
    expect(
      closeRefusal(failure("FORBIDDEN", 403, "organization_closed"))
    ).toEqual({
      panelLink: true,
      text: "Esta loja já foi encerrada. Veja a loja encerrada.",
    });
  });

  it("says only the owner can close it, with a 403 that has no other reason", () => {
    expect(closeRefusal(failure("FORBIDDEN", 403))).toEqual({
      panelLink: false,
      text: "Só o dono da loja pode encerrá-la. Nada foi encerrado.",
    });
  });

  it("asks to sign in again when the session ended", () => {
    expect(closeRefusal(failure("UNAUTHORIZED", 401))).toEqual({
      panelLink: false,
      text: "Sua sessão terminou. Entre de novo para encerrar a loja. Nada foi encerrado.",
    });
  });

  it("does not say the store was closed or not when the answer never came", () => {
    expect(closeRefusal(new TypeError("Failed to fetch"))).toEqual({
      panelLink: true,
      text: "O encerramento não foi confirmado. A loja pode ter sido encerrada: veja a loja encerrada antes de tentar novamente.",
    });
  });

  it("says it failed, that nothing was closed and to try again, when the server refused without a reason", () => {
    expect(closeRefusal(failure("BAD_REQUEST", 400))).toEqual({
      panelLink: false,
      text: "Não foi possível encerrar a loja. Nada foi encerrado. Tente novamente.",
    });
  });

  it("says the queue of this device is being read, or could not be", () => {
    expect(queueNotice({ kind: "unknown" }).lines).toEqual([
      "Conferindo as alterações guardadas neste aparelho…",
    ]);
    expect(queueNotice({ kind: "unreadable" }).lines).toEqual([
      "Não foi possível conferir as alterações guardadas neste aparelho. Recarregue a página e tente novamente.",
    ]);
  });
});
