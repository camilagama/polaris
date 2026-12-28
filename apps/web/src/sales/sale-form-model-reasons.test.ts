import { OWNER_MAX_RETROACTIVE_DAYS } from "@polaris/domain/sales/sale-dates";
import { describe, expect, it } from "vitest";
import {
  mapSaleSubmitError,
  SALE_SUBMIT_REASON_CODES,
} from "./sale-form-model";

const VARIANT_GONE =
  "Uma das variantes não existe mais nesta loja. Remova a linha, atualize os dados e revise a venda.";

const LOCK_HINT =
  "A venda foi bloqueada para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não duplica a venda se ela já tiver sido registrada.";

interface ReasonRow {
  code: "BAD_REQUEST" | "CONFLICT" | "NOT_FOUND";
  discardAttempt: boolean;
  kind: "bad_request" | "conflict" | "not_found";
  message: string;
  reason: string;
  refreshData: boolean;
}

const REASON_ROWS: readonly ReasonRow[] = [
  {
    code: "CONFLICT",
    discardAttempt: true,
    kind: "conflict",
    message:
      "A venda não foi registrada: falta estoque em um ou mais itens. Confira o saldo de cada um.",
    reason: "insufficient_stock",
    refreshData: true,
  },
  {
    code: "CONFLICT",
    discardAttempt: false,
    kind: "conflict",
    message:
      "A quantidade informada ultrapassa o limite de estoque permitido. Reduza a quantidade.",
    reason: "inventory_quantity_limit",
    refreshData: false,
  },
  {
    code: "CONFLICT",
    discardAttempt: false,
    kind: "conflict",
    message:
      "Um dos produtos foi arquivado ou removido e não pode mais ser vendido. Remova essa linha e atualize os dados.",
    reason: "sale_product_unavailable",
    refreshData: true,
  },
  {
    code: "NOT_FOUND",
    discardAttempt: false,
    kind: "not_found",
    message: VARIANT_GONE,
    reason: "inventory_variant_not_found",
    refreshData: true,
  },
  {
    code: "NOT_FOUND",
    discardAttempt: false,
    kind: "not_found",
    message: VARIANT_GONE,
    reason: "product_variant_not_found",
    refreshData: true,
  },
  {
    code: "NOT_FOUND",
    discardAttempt: false,
    kind: "not_found",
    message:
      "Um dos produtos não existe mais nesta loja. Remova a linha, atualize os dados e revise a venda.",
    reason: "product_not_found",
    refreshData: true,
  },
  {
    code: "CONFLICT",
    discardAttempt: false,
    kind: "conflict",
    message:
      "A forma de receber foi editada depois que você a escolheu. Atualize as formas de receber e revise a prévia de taxas e prazo antes de confirmar.",
    reason: "payment_profile_version_conflict",
    refreshData: true,
  },
  {
    code: "CONFLICT",
    discardAttempt: false,
    kind: "conflict",
    message:
      "A forma de receber escolhida foi arquivada. Atualize as formas de receber e escolha outra ou “Não informar”.",
    reason: "payment_profile_lifecycle_conflict",
    refreshData: true,
  },
  {
    code: "NOT_FOUND",
    discardAttempt: false,
    kind: "not_found",
    message:
      "A forma de receber escolhida não existe mais. Atualize as formas de receber e escolha novamente.",
    reason: "payment_profile_not_found",
    refreshData: true,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message:
      "A soma das partes não fecha o total da venda. Confira o valor de cada parte e confirme de novo.",
    reason: "sale_payment_split_mismatch",
    refreshData: false,
  },
  {
    code: "CONFLICT",
    discardAttempt: true,
    kind: "conflict",
    message:
      "O Polaris já registrou uma venda com a identificação desta tentativa, com dados diferentes. Confira o Histórico: se a venda já está lá, não confirme de novo.",
    reason: "sale_command_conflict",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: true,
    kind: "bad_request",
    message:
      "O horário da venda está adiantado em relação ao Polaris. Verifique o relógio do aparelho.",
    reason: "sale_occurred_in_future",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: true,
    kind: "bad_request",
    message: `A data da venda é mais antiga que o limite retroativo de ${OWNER_MAX_RETROACTIVE_DAYS} dias. Escolha uma data mais recente em “Data e hora da venda” e confirme de novo.`,
    reason: "sale_occurred_too_old",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message:
      "O total de descontos não pode ser maior que o subtotal. Revise os ajustes.",
    reason: "sale_discount_exceeds_subtotal",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message:
      "O pagamento informado é inválido. Revise método, parcelas e quem parcela.",
    reason: "invalid_sale_payment",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message:
      "Revise os ajustes: os valores devem ser positivos e percentual só vale para desconto e acréscimo.",
    reason: "invalid_sale_adjustment",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message:
      "Os dados da venda foram recusados na validação. Revise itens, ajustes e pagamento.",
    reason: "invalid_confirm_sale_command",
    refreshData: false,
  },
  {
    code: "BAD_REQUEST",
    discardAttempt: false,
    kind: "bad_request",
    message: "Algum valor ou o total da venda é grande demais.",
    reason: "sale_adjustment_limit",
    refreshData: false,
  },
];

describe("mapSaleSubmitError: o motivo que o servidor deu", () => {
  it("cobre exatamente os motivos da tabela de produção, cada um com uma frase só dele", () => {
    const reasons = REASON_ROWS.map((row) => row.reason);
    expect(new Set(reasons).size).toBe(reasons.length);
    expect([...reasons].sort()).toEqual([...SALE_SUBMIT_REASON_CODES].sort());
  });

  it.each(REASON_ROWS.map((row) => [row.code, row.reason, row] as const))(
    "%s / %s: frase, descarte e releitura",
    (code, reason, row) => {
      expect(mapSaleSubmitError({ code, data: { reason } }, [])).toStrictEqual({
        discardAttempt: row.discardAttempt,
        entry: null,
        kind: row.kind,
        message: row.message,
        reason,
        refreshData: row.refreshData,
        unknownOutcome: false,
      });
    }
  );

  it("descarta o pedido só nos quatro motivos em que reenviar o mesmo não adianta", () => {
    expect(
      REASON_ROWS.filter((row) => row.discardAttempt).map((row) => row.reason)
    ).toEqual([
      "insufficient_stock",
      "sale_command_conflict",
      "sale_occurred_in_future",
      "sale_occurred_too_old",
    ]);
  });
});

describe("mapSaleSubmitError: o código sem motivo ou com motivo que não vale", () => {
  it.each([
    [
      "UNAUTHORIZED",
      {
        kind: "unauthorized",
        message: "A venda não foi registrada.",
        refreshData: false,
      },
    ],
    [
      "FORBIDDEN",
      {
        kind: "forbidden",
        message:
          "Sua conta não tem permissão para registrar vendas nesta loja.",
        refreshData: false,
      },
    ],
    [
      "BAD_REQUEST",
      {
        kind: "bad_request",
        message:
          "O Polaris recusou os dados da venda. Revise itens, preços, ajustes e pagamento.",
        refreshData: false,
      },
    ],
    [
      "NOT_FOUND",
      {
        kind: "not_found",
        message:
          "Um produto, uma variante ou a forma de receber desta venda não existe mais nesta loja. Atualize os dados e revise a venda.",
        refreshData: true,
      },
    ],
    [
      "CONFLICT",
      {
        kind: "conflict",
        message:
          "A venda não foi registrada: algo mudou (estoque, produto ou forma de receber). Atualize os dados e revise a venda.",
        refreshData: true,
      },
    ],
  ] as const)("%s sem motivo diz a frase do código", (code, expected) => {
    expect(mapSaleSubmitError({ code }, [])).toStrictEqual({
      discardAttempt: false,
      entry: null,
      kind: expected.kind,
      message: expected.message,
      reason: null,
      refreshData: expected.refreshData,
      unknownOutcome: false,
    });
  });

  it.each(["BAD_REQUEST", "NOT_FOUND", "CONFLICT"] as const)(
    "%s com motivo desconhecido guarda o motivo e diz a frase do código",
    (code) => {
      const semMotivo = mapSaleSubmitError({ code }, []);
      const desconhecido = mapSaleSubmitError(
        { code, data: { reason: "something_new" } },
        []
      );
      expect(desconhecido.reason).toBe("something_new");
      expect(desconhecido.message).toBe(semMotivo.message);
      expect(desconhecido).toStrictEqual({
        ...semMotivo,
        reason: "something_new",
      });
    }
  );

  it.each(["UNAUTHORIZED", "FORBIDDEN"] as const)(
    "%s com motivo conhecido ignora o motivo",
    (code) => {
      const semMotivo = mapSaleSubmitError({ code }, []);
      for (const reason of ["insufficient_stock", "sale_command_conflict"]) {
        const failure = mapSaleSubmitError({ code, data: { reason } }, []);
        expect(failure.reason).toBeNull();
        expect(failure).toStrictEqual(semMotivo);
      }
    }
  );
});

describe("mapSaleSubmitError: a parte do pagamento que o servidor apontou", () => {
  const mismatch = (data: Record<string, unknown>) =>
    mapSaleSubmitError(
      {
        code: "BAD_REQUEST",
        data: { reason: "sale_payment_split_mismatch", ...data },
      },
      []
    );

  it.each([0, 1])("traz a parte %s", (part) => {
    expect(mismatch({ part })).toHaveProperty("part", part);
  });

  it.each([
    ["negativa", { part: -1 }],
    ["fracionária", { part: 1.5 }],
    ["texto", { part: "1" }],
    ["ausente", {}],
  ] as const)("não traz a chave com a parte %s", (_name, data) => {
    expect(mismatch(data)).not.toHaveProperty("part");
  });
});

describe("mapSaleSubmitError: sem resposta definitiva o resultado é incerto", () => {
  const uncertain = (kind: string, message: string) => ({
    discardAttempt: false,
    entry: null,
    kind,
    message,
    reason: null,
    refreshData: false,
    unknownOutcome: true,
  });

  it("sem conexão (TypeError)", () => {
    expect(
      mapSaleSubmitError(new TypeError("Failed to fetch"), [])
    ).toStrictEqual(
      uncertain(
        "network",
        `Sem conexão com o Polaris: não sabemos se a venda foi registrada. ${LOCK_HINT}`
      )
    );
  });

  it.each([
    "BAD_GATEWAY",
    "GATEWAY_TIMEOUT",
    "INTERNAL_SERVER_ERROR",
    "SERVICE_UNAVAILABLE",
    "TIMEOUT",
  ])("falha do servidor (%s)", (code) => {
    expect(mapSaleSubmitError({ code }, [])).toStrictEqual(
      uncertain(
        "server",
        `O Polaris não conseguiu concluir a venda agora e não sabemos se ela foi registrada. ${LOCK_HINT}`
      )
    );
  });

  it.each([
    ["erro comum", new Error("boom")],
    ["código fora da lista", { code: "TOO_MANY_REQUESTS" }],
    ["sem erro", undefined],
  ] as const)("desconhecido (%s)", (_name, error) => {
    expect(mapSaleSubmitError(error, [])).toStrictEqual(
      uncertain(
        "unknown",
        `Não foi possível confirmar se a venda foi registrada. ${LOCK_HINT}`
      )
    );
  });

  it("o motivo só refina 400, 404 e 409: num 5xx a frase é a do servidor", () => {
    expect(
      mapSaleSubmitError(
        {
          code: "SERVICE_UNAVAILABLE",
          data: { reason: "insufficient_stock" },
        },
        []
      )
    ).toStrictEqual(
      uncertain(
        "server",
        `O Polaris não conseguiu concluir a venda agora e não sabemos se ela foi registrada. ${LOCK_HINT}`
      )
    );
  });
});
