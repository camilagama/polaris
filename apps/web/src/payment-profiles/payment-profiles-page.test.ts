import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ResultNotice } from "@/ui/result-notice";
import {
  errorText,
  lifecycleNotConfirmedText,
  offersCheckAndClose,
  SAVE_NOT_CONFIRMED_TEXT,
  saveNotConfirmedText,
} from "./payment-profiles-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

describe("offersCheckAndClose", () => {
  it("todo aviso de dúvida que cita Fechar e conferir mostra o botão", () => {
    expect(offersCheckAndClose(SAVE_NOT_CONFIRMED_TEXT)).toBe(true);
    expect(
      offersCheckAndClose(`O Polaris está ocupado. ${SAVE_NOT_CONFIRMED_TEXT}`)
    ).toBe(true);
    expect(offersCheckAndClose(CHANGE_FAULT_UNKNOWN)).toBe(true);
  });

  it("sem dúvida, ou com o texto de outra tela, não mostra o botão", () => {
    expect(offersCheckAndClose(null)).toBe(false);
    expect(
      offersCheckAndClose("Esta forma de receber pode já ter sido salva.")
    ).toBe(false);
  });
});

describe("o 503 de Formas de receber", () => {
  const otherReason = {
    code: "SERVICE_UNAVAILABLE",
    data: { reason: "other" },
  };

  it("numa escrita, qualquer motivo dá o aviso de alteração não confirmada e pede conferir", () => {
    for (const error of [
      otherReason,
      { code: "SERVICE_UNAVAILABLE", data: { reason: "server_busy" } },
      { code: "SERVICE_UNAVAILABLE" },
    ]) {
      expect(saveNotConfirmedText(error)).toBe(CHANGE_FAULT_UNKNOWN);
    }
    expect(offersCheckAndClose(saveNotConfirmedText(otherReason))).toBe(true);
  });

  it("ao arquivar ou restaurar, qualquer motivo dá o aviso de alteração não confirmada", () => {
    for (const error of [
      otherReason,
      { code: "SERVICE_UNAVAILABLE", data: { reason: "server_busy" } },
      { code: "SERVICE_UNAVAILABLE" },
    ]) {
      expect(lifecycleNotConfirmedText(error)).toBe(CHANGE_FAULT_UNKNOWN);
    }
    expect(lifecycleNotConfirmedText({ code: "CONFLICT" })).toBeNull();
  });

  it("numa leitura, mantém o texto de antes", () => {
    expect(
      errorText(
        otherReason,
        "as formas de receber",
        "Não foi possível carregar as formas de receber. Tente novamente."
      )
    ).toBe("Não foi possível carregar as formas de receber. Tente novamente.");
  });

  it("sem código conhecido, diz para revisar os dados, sem a palavra operação", () => {
    expect(errorText({ code: "INTERNAL_SERVER_ERROR" })).toBe(
      "Não foi possível concluir. Revise os dados e tente novamente."
    );
  });

  it("um erro em forma de array com código mostra o texto genérico, não o do código", () => {
    const generic =
      "Não foi possível concluir. Revise os dados e tente novamente.";
    for (const code of ["CONFLICT", "FORBIDDEN", "NOT_FOUND", "BAD_REQUEST"]) {
      expect(errorText(Object.assign([], { code }))).toBe(generic);
    }
    expect(errorText([])).toBe(generic);
  });

  it("o conflito de versão diz que a forma de receber mudou em outro lugar", () => {
    const text = errorText({ code: "CONFLICT" });
    expect(text).toBe(
      "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada."
    );
    expect(text).not.toContain("solicitação");
    expect(text).not.toContain("Atualize a lista");
  });

  it("a sessão recusada diz que a forma de receber não foi alterada", () => {
    expect(errorText({ code: "UNAUTHORIZED" })).toBe(
      "Não foi possível alterar a forma de receber."
    );
  });

  it("a sessão recusada numa leitura mantém o texto da leitura", () => {
    expect(
      errorText(
        { code: "UNAUTHORIZED" },
        "as formas de receber",
        "Não foi possível carregar as formas de receber. Tente novamente."
      )
    ).toBe("Não foi possível carregar as formas de receber. Tente novamente.");
  });
});

describe("o aviso de resultado incerto", () => {
  const draw = (action: { label: string; onClick: () => void } | undefined) =>
    renderToStaticMarkup(
      createElement(ResultNotice, {
        error: null,
        notice: null,
        regionRef: null,
        uncertain: "Não deu para confirmar.",
        uncertainAction: action,
      })
    );

  it("com a ação, o botão de contorno fica sob a frase, à esquerda", () => {
    const markup = draw({
      label: "Fechar e conferir",
      onClick: () => undefined,
    });
    expect(markup).toContain("grid justify-items-start gap-2");
    expect(markup).not.toContain("flex-wrap");
    expect(markup.indexOf("Não deu para confirmar.")).toBeLessThan(
      markup.indexOf("Fechar e conferir")
    );
    const button = markup.slice(markup.lastIndexOf("<button"));
    expect(button).toContain("border");
    expect(button).not.toContain("underline");
  });

  it("sem a ação, a descrição não ganha o grid", () => {
    const markup = draw(undefined);
    expect(markup).toContain("Não deu para confirmar.");
    expect(markup).not.toContain("justify-items-start");
    expect(markup).not.toContain("<button");
  });
});
