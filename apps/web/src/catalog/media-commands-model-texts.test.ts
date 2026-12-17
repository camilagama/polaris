import { describe, expect, it } from "vitest";
import { MediaUploadHttpError } from "../lib/media-upload";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import {
  describeMediaFailure,
  type MediaFailureContext,
  replacementAbandonedText,
  replacementDoneText,
  replacementPendingText,
} from "./media-commands-model";

const CONTEXTS: readonly MediaFailureContext[] = [
  "list",
  "remove",
  "reorder",
  "upload",
  "prepare",
];

const CODE_FAILURES = [
  {
    code: "legal_acceptance_required",
    message:
      "Para continuar, leia e aceite os termos de uso e a política de privacidade.",
    reloadList: false,
    status: 403,
  },
  {
    code: "forbidden",
    message: "Sua conta não tem permissão para alterar este produto.",
    reloadList: false,
    status: 403,
  },
  {
    code: "tenant_access_denied",
    message: "Sua conta não tem permissão para alterar este produto.",
    reloadList: false,
    status: 403,
  },
  {
    code: "invalid_media_order",
    message:
      "A lista de imagens mudou em outro lugar. Recarregamos a lista; confira a ordem e tente novamente.",
    reloadList: true,
    status: 409,
  },
  {
    code: "not_found",
    message:
      "Este produto ou esta imagem não foi encontrado. Recarregamos a lista.",
    reloadList: true,
    status: 404,
  },
  {
    code: "product_media_limit",
    message:
      "Este produto já tem o máximo de imagens. Remova uma imagem para liberar um lugar e envie de novo.",
    reloadList: true,
    status: 409,
  },
  {
    code: "media_transform_quota_exceeded",
    message:
      "O envio de imagens está pausado: o limite mensal de processamento de imagens foi atingido. Nada foi perdido; tente novamente no início do próximo mês.",
    reloadList: false,
    status: 429,
  },
  {
    code: "media_image_too_large",
    message: "A imagem original ultrapassa 20 MB. Escolha um arquivo menor.",
    reloadList: false,
    status: 413,
  },
  {
    code: "unsupported_media_image",
    message: "O arquivo não é uma imagem JPEG, PNG ou WebP válida.",
    reloadList: false,
    status: 415,
  },
  {
    code: "invalid_media_crop",
    message:
      "A área de recorte não é válida. Ajuste a seleção e tente novamente.",
    reloadList: false,
    status: 400,
  },
  {
    code: "media_upload_command_conflict",
    message:
      "A tentativa de envio mudou. Selecione a imagem de novo e tente novamente.",
    reloadList: false,
    status: 409,
  },
  {
    code: "media_processing_unavailable",
    message: "O processamento de imagens está indisponível. Tente novamente.",
    reloadList: false,
    status: 503,
  },
] as const;

const DEFAULT_MESSAGES: Record<MediaFailureContext, string> = {
  list: "Não foi possível carregar as imagens. Tente novamente.",
  prepare:
    "Não foi possível preparar a imagem. Escolha outro arquivo e tente novamente.",
  remove: "Não foi possível remover a imagem. Tente novamente.",
  reorder: "Não foi possível mudar a ordem das imagens. Tente novamente.",
  upload: "Não foi possível carregar a imagem. Tente novamente.",
};

const SESSION_ENDED_MESSAGES: Record<MediaFailureContext, string> = {
  list: "Não foi possível carregar as imagens.",
  prepare: "A foto não foi preparada.",
  remove: "A imagem não foi removida.",
  reorder: "A ordem das imagens não foi alterada.",
  upload: "A foto não foi enviada.",
};

const NETWORK_MESSAGE =
  "Sem conexão. Tente novamente quando a conexão voltar; repetir é seguro.";

describe("describeMediaFailure: a frase de cada código do servidor", () => {
  it.each(
    CODE_FAILURES.map((failure) => ({
      ...failure,
      reloadListPhrase: failure.reloadList
        ? "pede recarregar a lista"
        : "não pede recarregar a lista",
    }))
  )(
    "$code diz a sua frase e $reloadListPhrase",
    ({ code, message, reloadList, status }) => {
      expect(
        describeMediaFailure("upload", new MediaUploadHttpError(code, status))
      ).toEqual({ message, reloadList });
    }
  );

  it("o código não muda a frase conforme o contexto", () => {
    for (const context of CONTEXTS) {
      expect(
        describeMediaFailure(
          context,
          new MediaUploadHttpError("not_found", 404)
        )
      ).toEqual({
        message:
          "Este produto ou esta imagem não foi encontrado. Recarregamos a lista.",
        reloadList: true,
      });
    }
  });

  it("os 12 códigos dão 11 frases diferentes: só forbidden e tenant_access_denied repetem a frase", () => {
    const messages = CODE_FAILURES.map(
      ({ code, status }) =>
        describeMediaFailure("upload", new MediaUploadHttpError(code, status))
          .message
    );
    expect(messages).toHaveLength(12);
    expect(new Set(messages).size).toBe(11);
    expect(messages[1]).toBe(messages[2]);
    expect(new Set([messages[0], ...messages.slice(2)]).size).toBe(11);
  });
});

describe("describeMediaFailure: sem código conhecido ou sem sessão", () => {
  it.each(CONTEXTS)(
    "%s: código desconhecido cai na frase do contexto",
    (context) => {
      expect(
        describeMediaFailure(context, new MediaUploadHttpError("outro", 500))
      ).toEqual(
        context === "remove" || context === "reorder"
          ? { message: CHANGE_FAULT_UNKNOWN, reloadList: true }
          : { message: DEFAULT_MESSAGES[context], reloadList: false }
      );
    }
  );

  it.each(CONTEXTS)(
    "%s: erro que não é HTTP cai na frase do contexto",
    (context) => {
      expect(describeMediaFailure(context, new Error("x"))).toEqual({
        message: DEFAULT_MESSAGES[context],
        reloadList: false,
      });
    }
  );

  it("as 5 frases de erro sem código são diferentes entre si", () => {
    expect(new Set(Object.values(DEFAULT_MESSAGES)).size).toBe(5);
  });

  it.each(CONTEXTS)(
    "%s: sessão acabada (401) diz o que não aconteceu",
    (context) => {
      expect(
        describeMediaFailure(
          context,
          new MediaUploadHttpError("unauthorized", 401)
        )
      ).toEqual({
        message: SESSION_ENDED_MESSAGES[context],
        reloadList: false,
      });
    }
  );

  it.each(CONTEXTS)(
    "%s: o código session_required também acaba a sessão",
    (context) => {
      expect(
        describeMediaFailure(
          context,
          new MediaUploadHttpError("session_required", 403)
        )
      ).toEqual({
        message: SESSION_ENDED_MESSAGES[context],
        reloadList: false,
      });
    }
  );

  it("as 5 frases de sessão acabada são diferentes entre si", () => {
    expect(new Set(Object.values(SESSION_ENDED_MESSAGES)).size).toBe(5);
  });
});

describe("describeMediaFailure: rede", () => {
  it.each(["list", "remove", "reorder", "upload"] as const)(
    "%s: falha de rede diz que está sem conexão",
    (context) => {
      expect(
        describeMediaFailure(context, new TypeError("fetch failed"))
      ).toEqual({ message: NETWORK_MESSAGE, reloadList: false });
    }
  );

  it("prepare: a falha de rede cai na frase do contexto", () => {
    expect(describeMediaFailure("prepare", new TypeError("x"))).toEqual({
      message: DEFAULT_MESSAGES.prepare,
      reloadList: false,
    });
  });
});

describe("avisos da substituição de imagem", () => {
  it("replacementPendingText", () => {
    expect(replacementPendingText).toBe(
      "A imagem anterior foi removida. Escolha o novo arquivo e envie; enquanto isso, o produto tem uma imagem a menos. A nova imagem entra no fim da lista e pode ser movida depois."
    );
  });

  it("replacementAbandonedText", () => {
    expect(replacementAbandonedText).toBe(
      "Substituição cancelada. A imagem anterior já foi removida, então o produto ficou com uma imagem a menos."
    );
  });

  it("replacementDoneText", () => {
    expect(replacementDoneText).toBe(
      "Imagem substituída. A nova imagem entrou no fim da lista; use Para antes e Para depois para ajustar a posição."
    );
  });

  it("os três avisos são diferentes entre si", () => {
    expect(
      new Set([
        replacementPendingText,
        replacementAbandonedText,
        replacementDoneText,
      ]).size
    ).toBe(3);
  });
});
