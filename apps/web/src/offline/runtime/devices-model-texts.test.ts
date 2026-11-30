import { describe, expect, it } from "vitest";
import {
  confirmLabel,
  deviceRows,
  EMPTY_SUPPORT,
  EMPTY_TITLE,
  END_OTHER_SESSIONS_HELP,
  END_OTHER_SESSIONS_LABEL,
  END_OTHER_SESSIONS_WARNING,
  KEEP_DEVICE_LABEL,
  LOADING_TEXT,
  OFFLINE_TEXT,
  RECOGNIZING_ACCOUNT_TEXT,
  RECOGNIZING_LEGAL_TEXT,
  RECOGNIZING_PLAN_TEXT,
  RECOGNIZING_TEXT,
  REVOKE_TITLE,
  REVOKE_WARNING,
  REVOKE_WARNING_NOTE,
  REVOKING_LABEL,
  recognitionText,
  revokeFailure,
  SESSION_ENDED_PANEL,
  SESSION_GONE_LIST_TEXT,
  SESSION_GONE_LOAD_PANEL,
  SESSION_GONE_PANEL,
  SESSION_OLD_PANEL,
} from "./devices-model";

const rpcError = (code: string) => Object.assign(new Error(code), { code });

describe("the words of the revocation confirmation", () => {
  it("title, what is lost and when to use it", () => {
    expect(REVOKE_TITLE).toBe("Revogar este aparelho?");
    expect(REVOKE_WARNING).toBe(
      "Ele perde o acesso e o que ainda não enviou (vendas, cadastros, movimentos) não será aceito. Não dá para desfazer."
    );
    expect(REVOKE_WARNING_NOTE).toBe(
      "Use para aparelho perdido ou roubado. Se ele estiver sem internet, só perde o acesso quando conectar."
    );
  });

  it("the option to end the other sessions: label, help and warning", () => {
    expect(END_OTHER_SESSIONS_LABEL).toBe("Encerrar também as outras sessões");
    expect(END_OTHER_SESSIONS_HELP).toBe(
      "Sai da sua conta em todos os outros celulares e computadores, menos neste. Eles vão pedir para entrar de novo. Marque se acha que alguém entrou na sua conta."
    );
    expect(END_OTHER_SESSIONS_WARNING).toBe(
      "Quem estiver usando sua conta em outro aparelho será desconectado agora."
    );
  });

  it("the two buttons of the choice and the one that keeps the device", () => {
    expect(confirmLabel(false)).toBe("Revogar aparelho");
    expect(confirmLabel(true)).toBe("Revogar e encerrar outras sessões");
    expect(KEEP_DEVICE_LABEL).toBe("Manter aparelho");
    expect(REVOKING_LABEL).toBe("Revogando…");
  });
});

describe("the words of the list", () => {
  it("loading, empty and offline", () => {
    expect(LOADING_TEXT).toBe("Carregando seus aparelhos…");
    expect(EMPTY_TITLE).toBe("Nenhum aparelho registrado nesta conta.");
    expect(EMPTY_SUPPORT).toBe(
      "Um aparelho aparece aqui depois que você abre o Polaris nele com internet."
    );
    expect(OFFLINE_TEXT).toBe(
      "Sem conexão. Para revogar um aparelho ou encerrar sessões, conecte-se à internet. Nada fica guardado para depois."
    );
  });

  it("a device with no name, or a blank one, is 'Aparelho sem nome'", () => {
    const base = {
      createdAt: "2026-05-01T10:00:00.000Z",
      id: "0199c2d0-0000-7000-8000-000000000001",
      lastSeenAt: "2026-05-02T10:00:00.000Z",
      revokedAt: null,
    };
    const [none] = deviceRows([{ ...base, label: null }] as never, null);
    const [blank] = deviceRows([{ ...base, label: "   " }] as never, null);
    expect(none?.labelText).toBe("Aparelho sem nome");
    expect(blank?.labelText).toBe("Aparelho sem nome");
  });

  it("the session is gone: the list asks to sign in again", () => {
    expect(SESSION_GONE_LIST_TEXT).toBe("Entre de novo para usar esta lista.");
  });
});

describe("the words while this device is not known", () => {
  it("waiting says the buttons release in an instant", () => {
    expect(RECOGNIZING_TEXT).toBe(
      "Estamos reconhecendo este aparelho. Os botões liberam em instantes."
    );
    expect(recognitionText("waiting", "starting")).toBe(
      "Estamos reconhecendo este aparelho. Os botões liberam em instantes."
    );
  });

  it("the plan, the acceptance and the account each have their way out", () => {
    expect(RECOGNIZING_PLAN_TEXT).toBe(
      "O modo offline faz parte do plano Pro."
    );
    expect(RECOGNIZING_LEGAL_TEXT).toBe(
      "Aceite os Termos de Uso e a Política de Privacidade para reconhecer este aparelho."
    );
    expect(RECOGNIZING_ACCOUNT_TEXT).toBe(
      "Entre de novo para reconhecer este aparelho."
    );
    expect(recognitionText("slow", "unavailable", "entitlement_denied")).toBe(
      "O modo offline faz parte do plano Pro."
    );
    expect(
      recognitionText("slow", "unavailable", "legal_acceptance_required")
    ).toBe(
      "Aceite os Termos de Uso e a Política de Privacidade para reconhecer este aparelho."
    );
    expect(recognitionText("slow", "unavailable", "session_refused")).toBe(
      "Entre de novo para reconhecer este aparelho."
    );
  });
});

describe("the panels that ask to sign in again", () => {
  it("the session of the browser was ended by the revocation", () => {
    expect(SESSION_ENDED_PANEL).toEqual({
      body: "O aparelho que você revogou usava a mesma sessão deste navegador, então ela foi encerrada. A revogação foi feita. Para continuar, entre de novo.",
      keptWork:
        "As operações que estavam guardadas neste aparelho continuam nele. Elas são enviadas quando você entrar de novo, com internet.",
      title: "Este navegador saiu da sua conta",
    });
  });

  it("the login is too old", () => {
    expect(SESSION_OLD_PANEL.title).toBe("Entre de novo para continuar");
    expect(SESSION_OLD_PANEL.body).toBe(
      "Por segurança, para revogar outro aparelho ou encerrar as outras sessões, seu login precisa ter menos de 15 minutos. Nada foi revogado. Entre de novo e volte aqui para revogar, logo depois de entrar."
    );
  });

  it("the session is gone, when acting and when loading", () => {
    expect(SESSION_GONE_PANEL.title).toBe("Entre de novo para continuar");
    expect(SESSION_GONE_PANEL.body).toBe(
      "Sua sessão acabou. Nada foi alterado. Entre de novo para continuar."
    );
    expect(SESSION_GONE_LOAD_PANEL.title).toBe("Entre de novo para continuar");
    expect(SESSION_GONE_LOAD_PANEL.body).toBe(
      "Sua sessão acabou. Entre de novo para continuar."
    );
  });
});

describe("the sentence of a revocation the server refused", () => {
  it("a device that is gone says the list was refreshed", () => {
    expect(revokeFailure(rpcError("NOT_FOUND"))).toEqual({
      kind: "message",
      text: "Este aparelho já não existe ou já foi revogado. Atualizamos a lista.",
      uncertain: false,
    });
  });
});
