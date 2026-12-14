import { describe, expect, it } from "vitest";
import { isLimitReached } from "../subscription/limit-help-model";
import {
  isProductAlreadyCreated,
  productDeleteRefusal,
  productErrorMessage,
} from "./product-errors";

/** The limit text has no unit but the variant, no Assinatura, no archiving or deleting, and no number. */
const NOT_IN_LIMIT_TEXT = /produtos|assinatura|arquiv|exclu|\d/i;

const ARCHIVE_RESTORE_CONFLICT =
  "O produto mudou em outro lugar. A lista foi atualizada.";

const refusal = (code: string, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    ...(reason ? { data: { reason } } : {}),
  });

describe("mensagem de erro de produto", () => {
  it("o aceite legal pendente tem texto próprio, para a leitura e para a escrita", () => {
    const error = refusal("FORBIDDEN", "legal_acceptance_required");
    expect(productErrorMessage(error)).toContain(
      "Não foi possível carregar os produtos"
    );
    expect(productErrorMessage(error, "create")).toContain("Não foi feito");
    // not the generic FORBIDDEN of the screen
    expect(productErrorMessage(error, "create")).not.toContain(
      "não tem acesso"
    );
  });

  it("a escrita que o servidor cortou (regime do Free) diz que pode ter sido salva, sem culpar a internet", () => {
    const cut = Object.assign(new Error("cut"), {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: "platform_cut" },
      status: 503,
    });
    for (const action of ["create", "update", "archive", "restore"] as const) {
      expect(productErrorMessage(cut, action)).toBe(
        "O Polaris está ocupado e não confirmou. Pode ter sido salvo: confira em alguns minutos antes de repetir."
      );
    }
    // a read keeps its own text: the reads try again by themselves
    expect(productErrorMessage(cut)).not.toContain("ocupado");
    // the Worker's own 503 is no cut of the platform
    const workerBusy = Object.assign(new Error("busy"), {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: "server_busy" },
      status: 503,
    });
    expect(productErrorMessage(workerBusy, "create")).not.toContain("ocupado");
  });

  it("a escrita que o servidor ocupado não confirmou diz que pode ter sido salva e não convida a repetir", () => {
    const busy = refusal("SERVICE_UNAVAILABLE", "server_busy");
    for (const action of ["create", "update", "archive", "restore"] as const) {
      const message = productErrorMessage(busy, action);
      expect(message).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
      expect(message).not.toContain("Tente novamente");
    }
    expect(productErrorMessage(busy)).toBe(
      "O catálogo está temporariamente indisponível. Tente novamente."
    );
  });

  it("um 503 com outro motivo também é dúvida de escrita, e a leitura mantém o texto dela", () => {
    const other = refusal("SERVICE_UNAVAILABLE", "other");
    for (const action of ["create", "update", "archive", "restore"] as const) {
      expect(productErrorMessage(other, action)).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
    }
    expect(productErrorMessage(other)).toBe(
      "O catálogo está temporariamente indisponível. Tente novamente."
    );
  });

  it("sessão recusada: ler diz que não carregou, escrever diz que o produto não mudou", () => {
    expect(productErrorMessage(refusal("UNAUTHORIZED"))).toBe(
      "Não foi possível carregar os produtos."
    );
    expect(productErrorMessage(refusal("UNAUTHORIZED"), "archive")).toBe(
      "O produto não foi alterado."
    );
  });

  it("o conflito depende do que se fazia", () => {
    expect(productErrorMessage(refusal("CONFLICT"), "update")).toContain(
      "categoria pode ter sido arquivada"
    );
    expect(productErrorMessage(refusal("CONFLICT"), "restore")).toBe(
      ARCHIVE_RESTORE_CONFLICT
    );
    expect(productErrorMessage(refusal("CONFLICT"))).toBe(
      "O produto mudou em outro lugar. Atualize a lista e tente novamente."
    );
  });

  it("arquivar e restaurar com a versão velha dizem que a lista já foi atualizada, sem mandar atualizar", () => {
    for (const action of ["archive", "restore"] as const) {
      const text = productErrorMessage(refusal("CONFLICT"), action);
      expect(text).toBe(ARCHIVE_RESTORE_CONFLICT);
      expect(text).not.toContain("Atualize a lista");
    }
    expect(productErrorMessage(refusal("CONFLICT"), "update")).toBe(
      "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente."
    );
    expect(productErrorMessage(refusal("CONFLICT"), "delete")).toBe(
      "O produto mudou em outro lugar. Atualize a lista e tente novamente."
    );
  });

  it("o limite de variantes do plano tem texto próprio no cadastro, sem número, sem Assinatura e sem mandar arquivar", () => {
    const limit = refusal("CONFLICT", "entitlement_limit_reached");
    const text = productErrorMessage(limit, "create");
    expect(text).toBe(
      "Seu plano chegou ao limite de variantes. Nada foi cadastrado."
    );
    expect(isLimitReached(limit)).toBe(true);
    expect(text).not.toMatch(NOT_IN_LIMIT_TEXT);
    // only the registration says it; the other actions keep their texts
    expect(productErrorMessage(limit, "update")).toContain("categoria pode");
    expect(productErrorMessage(limit, "restore")).toContain(
      "mudou em outro lugar"
    );
    // the code decides first: the same reason under another code is not the limit
    expect(
      isLimitReached(refusal("BAD_REQUEST", "entitlement_limit_reached"))
    ).toBe(false);
    expect(isLimitReached(refusal("CONFLICT"))).toBe(false);
  });

  it("o texto da categoria vale só para os motivos de categoria; conflito sem motivo conhecido recebe o texto neutro", () => {
    for (const reason of [
      "product_category_unavailable",
      "category_deleted",
      "category_lifecycle_conflict",
    ]) {
      expect(
        productErrorMessage(refusal("CONFLICT", reason), "create")
      ).toContain("categoria selecionada");
    }
    const neutral =
      "Não foi possível cadastrar o produto agora. Tente novamente.";
    for (const error of [
      refusal("CONFLICT"),
      refusal("CONFLICT", "motivo_que_nao_existe"),
      refusal("CONFLICT", "product_id_conflict"),
      refusal("CONFLICT", "entitlement_denied"),
    ]) {
      expect(productErrorMessage(error, "create")).toBe(neutral);
    }
  });

  it("o produto repetido com outros dados diz que já foi cadastrado, e não culpa a categoria", () => {
    const repeated = refusal("CONFLICT", "product_create_conflict");
    expect(productErrorMessage(repeated, "create")).toBe(
      "Este produto já foi cadastrado, com outros dados. Feche e confira na lista antes de cadastrar de novo."
    );
    expect(isProductAlreadyCreated(repeated)).toBe(true);
    expect(isProductAlreadyCreated(refusal("CONFLICT"))).toBe(false);
    expect(
      isProductAlreadyCreated(refusal("CONFLICT", "product_id_conflict"))
    ).toBe(false);
  });

  it("os demais códigos e o erro sem código", () => {
    expect(productErrorMessage(refusal("FORBIDDEN"))).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(productErrorMessage(refusal("BAD_REQUEST"), "create")).toBe(
      "Confira o nome (até 200 caracteres) e a descrição (até 5.000): um deles não é válido."
    );
    expect(productErrorMessage(refusal("NOT_FOUND"), "update")).toBe(
      "O produto não existe mais nesta loja."
    );
    expect(productErrorMessage(refusal("SERVICE_UNAVAILABLE"))).toContain(
      "temporariamente indisponível"
    );
    expect(productErrorMessage(new Error("rede"), "archive")).toBe(
      "Não foi possível concluir a alteração. Tente novamente."
    );
    expect(productErrorMessage("texto solto")).toBe(
      "Não foi possível carregar os produtos. Tente novamente."
    );
    expect(productErrorMessage("texto solto", "update")).toBe(
      "Não foi possível concluir a alteração. Tente novamente."
    );
  });
});

describe("recusa de Excluir produto", () => {
  const now = new Date("2026-11-12T15:00:00-03:00");
  const failure = (code: string, data?: Record<string, unknown>) =>
    Object.assign(new Error(code), { code, ...(data ? { data } : {}) });

  it("saldo diferente de zero diz quanto há, o que fazer e leva ao Estoque", () => {
    const refused = productDeleteRefusal(
      failure("CONFLICT", { reason: "product_stock_not_empty" }),
      "Jaqueta",
      3,
      now
    );
    expect(refused).toEqual({
      reread: false,
      text: "Não dá para excluir “Jaqueta” porque ele ainda tem 3 em estoque. Zere o estoque na baixa ou na contagem e tente novamente.",
      toStock: true,
    });
  });

  it("saldo de milhar leva o ponto", () => {
    const refused = productDeleteRefusal(
      failure("CONFLICT", { reason: "product_stock_not_empty" }),
      "Jaqueta",
      1234,
      now
    );
    expect(refused.text).toContain("porque ele ainda tem 1.234 em estoque.");
  });

  it("saldo que não deu para ler não inventa número", () => {
    const refused = productDeleteRefusal(
      failure("CONFLICT", { reason: "product_stock_not_empty" }),
      "Jaqueta",
      null,
      now
    );
    expect(refused.text).toContain("porque ele ainda tem estoque.");
    expect(refused.toStock).toBe(true);
  });

  it("o teto por hora diz a hora da liberação, arredondada para cima ao minuto", () => {
    const refused = productDeleteRefusal(
      failure("TOO_MANY_REQUESTS", {
        reason: "product_delete_rate_limited",
        retryAfterSeconds: 1501,
      }),
      "Jaqueta",
      null,
      now
    );
    expect(refused.toStock).toBe(false);
    expect(refused.reread).toBe(false);
    const expected = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date("2026-11-12T15:26:00-03:00"));
    expect(refused.text).toBe(
      `Você excluiu muitos produtos agora. Tente novamente às ${expected}.`
    );
  });

  it("o teto sem a espera do servidor diz daqui a pouco", () => {
    const refused = productDeleteRefusal(
      failure("TOO_MANY_REQUESTS", { reason: "product_delete_rate_limited" }),
      "Jaqueta",
      null,
      now
    );
    expect(refused.text).toBe(
      "Você excluiu muitos produtos agora. Tente novamente daqui a pouco."
    );
  });

  it("um 429 de outro motivo não é o do teto", () => {
    const refused = productDeleteRefusal(
      failure("TOO_MANY_REQUESTS", { reason: "rate_limited" }),
      "Jaqueta",
      null,
      now
    );
    expect(refused.text).not.toContain("excluiu muitos");
  });

  it("produto mudado (versão ou estado) diz que mudou em outro aparelho e pede a releitura", () => {
    for (const reason of [
      "product_version_conflict",
      "product_lifecycle_conflict",
    ]) {
      expect(
        productDeleteRefusal(
          failure("CONFLICT", { reason }),
          "Jaqueta",
          null,
          now
        )
      ).toEqual({
        reread: true,
        text: "“Jaqueta” mudou em outro aparelho. Atualize a lista e tente novamente.",
        toStock: false,
      });
    }
  });

  it("sem resposta do servidor não diz que excluiu: diz que não confirmou e pode ter sido salvo", () => {
    const refused = productDeleteRefusal(
      new TypeError("Failed to fetch"),
      "Jaqueta",
      null,
      now
    );
    expect(refused.text).toBe(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
    expect(refused.reread).toBe(true);
  });
});
