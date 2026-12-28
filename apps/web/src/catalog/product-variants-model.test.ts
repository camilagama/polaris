import type { ProductVariantOptionName } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { planRoom } from "../subscription/limit-help-model";
import {
  ALL_COMBINATIONS_PRESENT,
  addAllCombinations,
  addAllCombinationsLabel,
  addCombinationReason,
  clearDefaultSkuLabel,
  clearedDefaultSkuNotice,
  combinationCap,
  duplicateSkuMessage,
  emptyConfigurationDraft,
  isConfigurationDraftEmpty,
  isDuplicateSkuError,
  isVariantWriteInDoubt,
  MAX_VARIANTS,
  missingCombinationCount,
  missingCombinations,
  optionLabel,
  optionValueLengthError,
  optionValuesError,
  overCapMessage,
  parseOptionValues,
  productOptionValues,
  selectedOptionNames,
  skuLengthError,
  validateVariantDrafts,
  variantErrorMessage,
  variantLabel,
  variantSkuErrorMessage,
} from "./product-variants-model";

/** The limit text blames no change of the product, and has no number and no archiving. */
const NOT_IN_LIMIT_TEXT = /mudou|já foram configuradas|\d|arquiv/;

const refusal = (code: string, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    ...(reason ? { data: { reason } } : {}),
    ...(code === "SERVICE_UNAVAILABLE" ? { status: 503 } : {}),
  });

describe("valores das opções, um por linha", () => {
  it("separa por linha (LF e CRLF), apara espaços e descarta linhas vazias", () => {
    expect(parseOptionValues(" Azul \r\n\r\nPreta\n  \nVerde")).toEqual([
      "Azul",
      "Preta",
      "Verde",
    ]);
  });

  it("pede ao menos um valor", () => {
    expect(optionValuesError("")).toBe(
      "Informe ao menos um valor, um por linha."
    );
  });

  it("recusa repetidos sem diferenciar maiúsculas, e aceita valores distintos", () => {
    expect(optionValuesError("Azul\nazul")).toBe(
      "Remova valores repetidos nesta opção."
    );
    expect(optionValuesError("Azul\nPreta")).toBeNull();
  });

  it("aceita 80 caracteres por valor, contados como o domínio (um emoji é um), e diz quantos tem o mais longo", () => {
    const emoji = "\u{1F600}";
    expect(
      optionValuesError(`${"a".repeat(80)}\n${emoji.repeat(80)}`)
    ).toBeNull();
    expect(optionValuesError(`P\n${"a".repeat(91)}`)).toBe(
      "Use até 80 caracteres por valor. A linha 2 tem 91."
    );
    expect(optionValuesError(emoji.repeat(81))).toBe(
      "Use até 80 caracteres por valor. A linha 1 tem 81."
    );
  });

  it("diz o número da linha como a pessoa vê, contando linhas em branco e quebras do Windows", () => {
    expect(optionValuesError(`Azul\r\n\r\n${"a".repeat(99)}`)).toBe(
      "Use até 80 caracteres por valor. A linha 3 tem 99."
    );
  });

  it("com várias linhas longas, lista quais passam do limite; acima de três, as três primeiras e quantas mais", () => {
    const long = "a".repeat(81);
    const lines = (longAt: number[]) =>
      Array.from({ length: 9 }, (_, index) =>
        longAt.includes(index + 1) ? long : `v${index}`
      ).join("\n");
    expect(optionValuesError(lines([2, 5]))).toBe(
      "Use até 80 caracteres por valor. As linhas 2 e 5 passam de 80."
    );
    expect(optionValuesError(lines([2, 5, 7]))).toBe(
      "Use até 80 caracteres por valor. As linhas 2, 5 e 7 passam de 80."
    );
    expect(optionValuesError(lines([1, 2, 5, 7]))).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2, 5 e mais 1 passam de 80."
    );
    expect(optionValuesError(lines([1, 2, 3, 4, 5, 6]))).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2, 3 e mais 3 passam de 80."
    );
  });

  it("um valor longo desliga o salvar e diz em qual opção, sem tirar o que foi digitado", () => {
    const lines = { color: `Azul\n${"a".repeat(81)}`, model: "", size: "P" };
    const result = validateVariantDrafts(
      ["color", "size"],
      productOptionValues(lines),
      [{ values: { color: "Azul", size: "P" } }]
    );
    expect(result.canSubmit).toBe(false);
    expect(result.tooLongOptions).toEqual(["color"]);
    expect(productOptionValues(lines).color).toEqual(["Azul", "a".repeat(81)]);
  });

  it("diz uma causa só do salvar desligado, na ordem: opções, SKU padrão, valores, lista vazia, repetida, incompleta", () => {
    const values = productOptionValues({ color: "Azul", model: "", size: "" });
    const blocker = (
      names: Parameters<typeof validateVariantDrafts>[0],
      lines: Parameters<typeof validateVariantDrafts>[1],
      rows: Parameters<typeof validateVariantDrafts>[2],
      hasSku = false
    ) => validateVariantDrafts(names, lines, rows, hasSku).saveBlocker;
    const row = { values: { color: "Azul" } };
    expect(blocker([], values, [row], true)).toBe("no_options");
    expect(blocker(["color"], values, [row], true)).toBe("default_sku");
    expect(
      blocker(
        ["color"],
        productOptionValues({ color: "", model: "", size: "" }),
        [row]
      )
    ).toBe("invalid_values");
    expect(blocker(["color"], values, [])).toBe("no_combinations");
    expect(blocker(["color"], values, [row, row])).toBe("not_unique");
    expect(blocker(["color"], values, [{ values: {} }])).toBe("incomplete");
    expect(blocker(["color"], values, [row])).toBeNull();
  });

  it("lê as três opções de uma vez", () => {
    expect(
      productOptionValues({ color: "Azul\nPreta", model: "", size: "P" })
    ).toEqual({ color: ["Azul", "Preta"], model: [], size: ["P"] });
  });
});

describe("tamanho do SKU", () => {
  it("aceita 64 caracteres depois de aparar e diz a contagem de agora acima disso", () => {
    expect(skuLengthError(` ${"A".repeat(64)} `)).toBeNull();
    expect(skuLengthError("A".repeat(71))).toBe(
      "Use até 64 caracteres. Agora são 71."
    );
  });

  it("conta caracteres como o domínio: 64 emojis cabem, 65 não", () => {
    const emoji = "\u{1F600}";
    expect(skuLengthError(emoji.repeat(64))).toBeNull();
    expect(skuLengthError(emoji.repeat(65))).toBe(
      "Use até 64 caracteres. Agora são 65."
    );
  });

  it("escreve a contagem de 1.000 caracteres ou mais com o ponto do milhar", () => {
    expect(skuLengthError("A".repeat(1234))).toBe(
      "Use até 64 caracteres. Agora são 1.234."
    );
  });
});

describe("tamanho do valor de opção, por linha do campo", () => {
  const emoji = "\u{1F600}";
  const over = (line: number, count: number) =>
    `Use até 80 caracteres por valor. A linha ${line} tem ${count}.`;

  it("escreve a contagem de 1.000 caracteres ou mais com o ponto do milhar", () => {
    expect(optionValueLengthError("a".repeat(1234))).toBe(
      "Use até 80 caracteres por valor. A linha 1 tem 1.234."
    );
  });

  it("aceita 80 caracteres e diz a linha e a contagem com 81", () => {
    expect(optionValueLengthError("a".repeat(80))).toBeNull();
    expect(optionValueLengthError("a".repeat(81))).toBe(over(1, 81));
  });

  it("conta depois de aparar: 80 com espaços nas pontas cabem, um espaço no meio a mais não", () => {
    expect(optionValueLengthError(`  ${"a".repeat(80)}  `)).toBeNull();
    expect(optionValueLengthError(`${"a".repeat(40)} ${"a".repeat(40)}`)).toBe(
      over(1, 81)
    );
  });

  it("conta por caractere: 80 emojis cabem, 81 não", () => {
    expect(emoji.repeat(80)).toHaveLength(160);
    expect(optionValueLengthError(emoji.repeat(80))).toBeNull();
    expect(optionValueLengthError(emoji.repeat(81))).toBe(over(1, 81));
  });

  it("numera pelo que a pessoa vê: a linha em branco ocupa um número, com \\n e com \\r\\n", () => {
    const long = "a".repeat(82);
    expect(optionValueLengthError(`P\n\n${long}`)).toBe(over(3, 82));
    expect(optionValueLengthError(`P\r\n\r\n${long}`)).toBe(over(3, 82));
  });

  it("duas linhas longas dizem as linhas no plural", () => {
    const long = "a".repeat(81);
    expect(optionValueLengthError(`${long}\nP\n${long}`)).toBe(
      "Use até 80 caracteres por valor. As linhas 1 e 3 passam de 80."
    );
  });

  it("três linhas longas listam 1, 2 e 3", () => {
    const long = "a".repeat(81);
    expect(optionValueLengthError(`${long}\n${long}\n${long}`)).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2 e 3 passam de 80."
    );
  });

  it("'e mais N' escreve as linhas restantes com o ponto do milhar", () => {
    const long = "a".repeat(81);
    expect(
      optionValueLengthError(
        Array.from({ length: 1237 }, () => long).join("\n")
      )
    ).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2, 3 e mais 1.234 passam de 80."
    );
  });

  it("quatro ou mais mostram as três primeiras e 'e mais N'", () => {
    const long = "a".repeat(81);
    const lines = (count: number) =>
      Array.from({ length: count }, () => long).join("\n");
    expect(optionValueLengthError(lines(4))).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2, 3 e mais 1 passam de 80."
    );
    expect(optionValueLengthError(lines(6))).toBe(
      "Use até 80 caracteres por valor. As linhas 1, 2, 3 e mais 3 passam de 80."
    );
  });

  it("texto vazio e só espaços não têm erro", () => {
    expect(optionValueLengthError("")).toBeNull();
    expect(optionValueLengthError("   \n  ")).toBeNull();
  });
});

describe("opções marcadas", () => {
  it("saem sempre na ordem Modelo, Cor, Tamanho, não na ordem do clique", () => {
    expect(selectedOptionNames(["size", "model", "color"])).toEqual([
      "model",
      "color",
      "size",
    ]);
  });

  it("o nome de cada opção vem em português", () => {
    expect(optionLabel("model")).toBe("Modelo");
    expect(optionLabel("color")).toBe("Cor");
    expect(optionLabel("size")).toBe("Tamanho");
  });
});

describe("validação das combinações", () => {
  const values = { color: ["Azul", "Preta"], model: [], size: ["P", "M"] };
  const names: ProductVariantOptionName[] = ["color", "size"];

  it("sem opção marcada nada se adiciona nem se salva", () => {
    const result = validateVariantDrafts([], values, []);
    expect(result.canAdd).toBe(false);
    expect(result.canSubmit).toBe(false);
  });

  describe("o motivo de não poder adicionar, uma frase por causa", () => {
    const row = (index: number) => ({
      values: { color: "Azul", size: String(index) },
    });
    const full = Array.from({ length: MAX_VARIANTS }, (_, index) => row(index));

    it("nenhuma opção marcada", () => {
      const result = validateVariantDrafts([], values, []);
      const blocker = result.addBlocker;
      expect(result.canAdd).toBe(false);
      expect(blocker).toBe("no_options");
      expect(addCombinationReason(blocker)).toBeNull();
    });

    it("opção marcada sem valor", () => {
      const missingValues = { color: ["Azul"], model: [], size: [] };
      const blocker = validateVariantDrafts(
        names,
        missingValues,
        []
      ).addBlocker;
      expect(blocker).toBe("missing_values");
      expect(addCombinationReason(blocker)).toBe(
        "Preencha os valores de cada opção para adicionar combinações."
      );
    });

    it("valor repetido ou acima de 80 caracteres", () => {
      const repeated = { color: ["Azul", "azul"], model: [], size: ["P"] };
      const tooLong = { color: ["a".repeat(81)], model: [], size: ["P"] };
      for (const bad of [repeated, tooLong]) {
        const blocker = validateVariantDrafts(names, bad, []).addBlocker;
        expect(blocker).toBe("invalid_values");
        expect(addCombinationReason(blocker)).toBe(
          "Corrija os valores das opções para adicionar combinações."
        );
      }
    });

    it("50 combinações", () => {
      const blocker = validateVariantDrafts(names, values, full).addBlocker;
      expect(blocker).toBe("limit");
      expect(addCombinationReason(blocker)).toBe(
        "O limite é de 50 combinações por produto."
      );
    });

    it("com mais de uma causa vale a ordem: nenhuma opção, sem valor, repetido ou longo, limite", () => {
      const missingAndRepeated = {
        color: ["Azul", "azul"],
        model: [],
        size: [],
      };
      expect(
        validateVariantDrafts(names, missingAndRepeated, full).addBlocker
      ).toBe("missing_values");
      const repeated = { color: ["Azul", "azul"], model: [], size: ["P"] };
      expect(validateVariantDrafts(names, repeated, full).addBlocker).toBe(
        "invalid_values"
      );
      expect(validateVariantDrafts([], repeated, full).addBlocker).toBe(
        "no_options"
      );
    });

    it("cada causa desliga canAdd", () => {
      const repeated = { color: ["Azul", "azul"], model: [], size: ["P"] };
      const missingValues = { color: ["Azul"], model: [], size: [] };
      for (const result of [
        validateVariantDrafts([], values, []),
        validateVariantDrafts(names, missingValues, []),
        validateVariantDrafts(names, repeated, []),
        validateVariantDrafts(names, values, full),
      ]) {
        expect(result.canAdd).toBe(false);
      }
    });

    it("sem causa, o botão pode adicionar", () => {
      expect(validateVariantDrafts(names, values, full.slice(1))).toMatchObject(
        {
          addBlocker: null,
          canAdd: true,
        }
      );
      expect(validateVariantDrafts(names, values, [])).toMatchObject({
        addBlocker: null,
        canAdd: true,
      });
      expect(addCombinationReason(null)).toBeNull();
    });
  });

  it("com opções válidas já se pode adicionar, mas salvar pede ao menos uma combinação completa", () => {
    expect(validateVariantDrafts(names, values, []).canAdd).toBe(true);
    expect(validateVariantDrafts(names, values, []).canSubmit).toBe(false);
    expect(
      validateVariantDrafts(names, values, [
        { values: { color: "Azul", size: "P" } },
      ]).canSubmit
    ).toBe(true);
  });

  it("combinação com opção sem valor, ou com valor que não está na lista, não salva", () => {
    expect(
      validateVariantDrafts(names, values, [
        { values: { color: "Azul", size: "" } },
      ]).canSubmit
    ).toBe(false);
    expect(
      validateVariantDrafts(names, values, [
        { values: { color: "Verde", size: "P" } },
      ]).canSubmit
    ).toBe(false);
  });

  it("duas combinações iguais (sem diferenciar maiúsculas) não salvam e dizem que não são únicas", () => {
    const result = validateVariantDrafts(names, values, [
      { values: { color: "Azul", size: "P" } },
      { values: { color: "azul", size: "p" } },
    ]);
    expect(result.combinationsAreUnique).toBe(false);
    expect(result.canSubmit).toBe(false);
  });

  it("linhas ainda sem todos os valores não contam como repetidas (P-5), mas também não salvam", () => {
    const empty = validateVariantDrafts(names, values, [
      { values: { color: "", size: "" } },
      { values: { color: "", size: "" } },
    ]);
    expect(empty.combinationsAreUnique).toBe(true);
    expect(empty.canSubmit).toBe(false);
    const partial = validateVariantDrafts(names, values, [
      { values: { color: "Azul", size: "" } },
      { values: { color: "Azul", size: "" } },
    ]);
    expect(partial.combinationsAreUnique).toBe(true);
    expect(partial.canSubmit).toBe(false);
  });

  it("uma linha vazia ao lado de duas iguais e completas não esconde a repetição", () => {
    const result = validateVariantDrafts(names, values, [
      { values: { color: "", size: "" } },
      { values: { color: "Azul", size: "P" } },
      { values: { color: "Azul", size: "P" } },
    ]);
    expect(result.combinationsAreUnique).toBe(false);
  });

  it("uma opção com valores inválidos trava tanto o adicionar quanto o salvar", () => {
    const result = validateVariantDrafts(names, { ...values, size: [] }, [
      { values: { color: "Azul", size: "P" } },
    ]);
    expect(result.invalidOptions).toEqual(["size"]);
    expect(result.canAdd).toBe(false);
    expect(result.canSubmit).toBe(false);
  });

  it(`o teto é de ${MAX_VARIANTS}: com ${MAX_VARIANTS} não se adiciona mais, e ${MAX_VARIANTS + 1} não salva`, () => {
    // two options, so that the rows pass the limit and no option has more values than it takes
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        values: {
          color: `Cor ${Math.floor(index / 2)}`,
          size: index % 2 ? "M" : "P",
        },
      }));
    const colors = {
      color: [
        ...new Set(many(MAX_VARIANTS + 1).map((row) => row.values.color)),
      ],
      model: [],
      size: ["P", "M"],
    };
    const atLimit = validateVariantDrafts(names, colors, many(MAX_VARIANTS));
    expect(atLimit.canAdd).toBe(false);
    expect(atLimit.canSubmit).toBe(true);
    expect(
      validateVariantDrafts(names, colors, many(MAX_VARIANTS + 1)).canSubmit
    ).toBe(false);
  });
});

describe("rótulo da variante", () => {
  const variant = (
    overrides: Partial<Parameters<typeof variantLabel>[0]>
  ): Parameters<typeof variantLabel>[0] => ({
    id: "v",
    isDefault: false,
    listPrice: null,
    position: null,
    sku: null,
    values: [],
    ...overrides,
  });

  it("a variante padrão sem valores é 'Variante padrão'", () => {
    expect(variantLabel(variant({ isDefault: true }), 0)).toBe(
      "Variante padrão"
    );
  });

  it("as configuradas listam opção: valor, na ordem em que vieram", () => {
    expect(
      variantLabel(
        variant({
          values: [
            {
              optionName: "color",
              optionValueId: "v1",
              optionValueName: "Azul",
            },
            { optionName: "size", optionValueId: "v2", optionValueName: "M" },
          ],
        }),
        2
      )
    ).toBe("Cor: Azul · Tamanho: M");
  });

  it("sem valores e não padrão, cai no número da posição", () => {
    expect(variantLabel(variant({}), 2)).toBe("Variante 3");
  });
});

describe("mensagens de erro das variantes", () => {
  it("falta de aceite legal tem texto próprio, não o genérico", () => {
    const error = refusal("FORBIDDEN", "legal_acceptance_required");
    expect(variantErrorMessage(error, "as variantes")).toContain(
      "Não foi possível carregar as variantes"
    );
    expect(variantErrorMessage(error)).not.toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
  });

  it("cada código tem a sua frase", () => {
    expect(variantErrorMessage(refusal("FORBIDDEN"))).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(variantErrorMessage(refusal("BAD_REQUEST"))).toBe(
      "Revise os valores e as combinações informadas."
    );
    expect(variantErrorMessage(refusal("NOT_FOUND"))).toBe(
      "O produto não existe mais nesta loja."
    );
    expect(variantErrorMessage(refusal("CONFLICT"))).toContain(
      "Confira as variantes"
    );
    // the plan's limit is said as the limit, never as "the product changed" (L1 of the corte 1.6, AC-1)
    expect(
      variantErrorMessage(refusal("CONFLICT", "entitlement_limit_reached"))
    ).toBe("Seu plano chegou ao limite de variantes. Nada foi alterado.");
    expect(
      variantErrorMessage(refusal("CONFLICT", "entitlement_limit_reached"))
    ).not.toMatch(NOT_IN_LIMIT_TEXT);
    // the other conflicts keep their text
    expect(
      variantErrorMessage(refusal("CONFLICT", "product_version_conflict"))
    ).toBe(
      "O produto mudou ou as variantes já foram configuradas. Confira as variantes e tente novamente."
    );
    // saving, the server's cut may have saved: never "unavailable"
    expect(
      variantErrorMessage(refusal("SERVICE_UNAVAILABLE", "platform_cut"))
    ).toContain("O Polaris está ocupado e não confirmou");
    expect(
      variantErrorMessage(
        refusal("SERVICE_UNAVAILABLE", "platform_cut"),
        "as variantes"
      )
    ).toContain("temporariamente indisponível");
    // the Worker's own 503 may have been saved too: the write says so, the read keeps its text
    expect(
      variantErrorMessage(refusal("SERVICE_UNAVAILABLE", "server_busy"))
    ).toBe(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
    expect(
      variantErrorMessage(
        refusal("SERVICE_UNAVAILABLE", "server_busy"),
        "as variantes"
      )
    ).toContain("temporariamente indisponível");
    // a 503 of another reason is the same doubt on a write, and the read keeps its text
    expect(variantErrorMessage(refusal("SERVICE_UNAVAILABLE", "other"))).toBe(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
    expect(
      variantErrorMessage(
        refusal("SERVICE_UNAVAILABLE", "other"),
        "as variantes"
      )
    ).toContain("temporariamente indisponível");
    // the Worker's own 503 is no cut of the platform
    expect(
      variantErrorMessage(refusal("SERVICE_UNAVAILABLE", "server_busy"))
    ).not.toContain("ocupado");
    expect(variantErrorMessage(new Error("rede"))).toBe(
      "Não foi possível salvar as variantes. Tente novamente."
    );
  });

  it("um 503 que só traz o código, sem status, deixa a escrita em dúvida", () => {
    const codeOnly = Object.assign(new Error("SERVICE_UNAVAILABLE"), {
      code: "SERVICE_UNAVAILABLE",
    });
    expect(isVariantWriteInDoubt(codeOnly)).toBe(true);
    expect(variantErrorMessage(codeOnly)).toBe(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    );
    expect(
      isVariantWriteInDoubt(
        Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" })
      )
    ).toBe(false);
  });

  it("a leitura que falha sem código conhecido ou sem sessão não fala em salvar", () => {
    const unknown = variantErrorMessage(new Error("rede"), "as variantes");
    const unauthorized = variantErrorMessage(
      refusal("UNAUTHORIZED"),
      "as variantes"
    );
    expect(unknown).toBe(
      "Não foi possível carregar as variantes. Tente novamente."
    );
    expect(unauthorized).toBe("Não foi possível carregar as variantes.");
    expect(unknown).not.toContain("salvar");
    expect(unauthorized).not.toContain("salvar");
  });

  it("a escrita sem código conhecido ou sem sessão fala só em salvar", () => {
    expect(variantErrorMessage(refusal("UNAUTHORIZED"))).toBe(
      "Não foi possível salvar as variantes."
    );
    expect(variantErrorMessage(new Error("rede"))).toBe(
      "Não foi possível salvar as variantes. Tente novamente."
    );
  });

  it("SKU repetido é dito no campo, com o SKU, e nunca se confunde com o produto que mudou (U-14)", () => {
    const duplicate = refusal("CONFLICT", "duplicate_sku");
    expect(isDuplicateSkuError(duplicate)).toBe(true);
    expect(
      isDuplicateSkuError(refusal("CONFLICT", "product_version_conflict"))
    ).toBe(false);
    expect(isDuplicateSkuError(refusal("CONFLICT"))).toBe(false);
    expect(isDuplicateSkuError(refusal("BAD_REQUEST", "duplicate_sku"))).toBe(
      false
    );
    expect(duplicateSkuMessage("  CAM-001 ")).toBe(
      "O SKU CAM-001 já está em uso por outra variante. Use outro código."
    );
  });

  it("o conflito de versão fala do produto; os outros erros seguem a regra geral", () => {
    expect(variantSkuErrorMessage(refusal("CONFLICT"))).toBe(
      "O produto mudou. Atualize as variantes antes de tentar novamente."
    );
    expect(variantSkuErrorMessage(refusal("NOT_FOUND"))).toBe(
      variantErrorMessage(refusal("NOT_FOUND"))
    );
  });
});

describe("draft of the configuration kept by the dialog", () => {
  it("is empty with nothing picked or typed, and not with an option, a value line or a combination", () => {
    expect(isConfigurationDraftEmpty(emptyConfigurationDraft)).toBe(true);
    expect(
      isConfigurationDraftEmpty({
        ...emptyConfigurationDraft,
        selectedOptions: ["color"],
      })
    ).toBe(false);
    expect(
      isConfigurationDraftEmpty({
        ...emptyConfigurationDraft,
        valueLines: { ...emptyConfigurationDraft.valueLines, size: "P" },
      })
    ).toBe(false);
    expect(
      isConfigurationDraftEmpty({
        ...emptyConfigurationDraft,
        variants: [{ values: {} }],
      })
    ).toBe(false);
  });
});

describe("the SKU the warning's button erases", () => {
  it("the button names the SKU of the default variant", () => {
    expect(clearDefaultSkuLabel("ABC-123")).toBe(
      'Limpar SKU "ABC-123" da variante padrão'
    );
  });

  it("the notice after the action names it too", () => {
    expect(clearedDefaultSkuNotice("ABC-123")).toBe(
      'SKU "ABC-123" apagado da variante padrão.'
    );
  });
});

describe("Adicionar todas as combinações", () => {
  const colorAndSize: ProductVariantOptionName[] = ["color", "size"];
  const values = productOptionValues({
    color: "Preta\nBranca\nAzul",
    model: "",
    size: "P\nM\nG\nGG",
  });
  const productCap = combinationCap(null);

  it("lists the cartesian product in the order of the options and of the lines", () => {
    const missing = missingCombinations(colorAndSize, values, []);
    expect(missing).toHaveLength(12);
    expect(missing.slice(0, 5).map((variant) => variant.values)).toEqual([
      { color: "Preta", size: "P" },
      { color: "Preta", size: "M" },
      { color: "Preta", size: "G" },
      { color: "Preta", size: "GG" },
      { color: "Branca", size: "P" },
    ]);
  });

  it("follows the fixed order of the options, not the order they were ticked", () => {
    const names = selectedOptionNames(["size", "model", "color"]);
    const missing = missingCombinations(
      names,
      productOptionValues({ color: "Azul", model: "Slim\nReta", size: "M" }),
      []
    );
    expect(missing.map((variant) => variant.values)).toEqual([
      { color: "Azul", model: "Slim", size: "M" },
      { color: "Azul", model: "Reta", size: "M" },
    ]);
  });

  it("skips the combinations the list already has, in any case and with spaces", () => {
    const existing = [
      { values: { color: "preta", size: " m " } },
      { values: { color: "Azul", size: "GG" } },
    ];
    const result = addAllCombinations(
      colorAndSize,
      values,
      existing,
      productCap
    );
    expect(result.kind).toBe("added");
    if (result.kind !== "added") {
      return;
    }
    expect(result.variants).toHaveLength(12);
    expect(result.variants.slice(0, 2)).toEqual(existing);
    const keys = result.variants.map((variant) =>
      `${variant.values.color}|${variant.values.size}`.toLowerCase().trim()
    );
    expect(keys).not.toContain("preta|m");
    expect(
      validateVariantDrafts(
        colorAndSize,
        values,
        result.variants.map((variant, index) =>
          index === 0 ? { values: { color: "Preta", size: "M" } } : variant
        )
      ).canSubmit
    ).toBe(true);
  });

  it("keeps a row still missing a value and adds every combination after it", () => {
    const result = addAllCombinations(
      colorAndSize,
      values,
      [{ values: { color: "Preta", size: "" } }],
      productCap
    );
    expect(result.kind === "added" && result.variants.length).toBe(13);
  });

  it("says when every combination is already in the list", () => {
    const all = missingCombinations(colorAndSize, values, []);
    expect(addAllCombinations(colorAndSize, values, all, productCap)).toEqual({
      kind: "nothing_new",
    });
    expect(ALL_COMBINATIONS_PRESENT).toBe(
      "Todas as combinações já estão na lista."
    );
  });

  it("adds nothing past the product's limit of 50, not even the ones that fit (AC-1)", () => {
    const many = productOptionValues({
      color: Array.from({ length: 6 }, (_, index) => `Cor ${index}`).join("\n"),
      model: "",
      size: Array.from({ length: 9 }, (_, index) => `T${index}`).join("\n"),
    });
    const existing = [{ values: { color: "Cor 0", size: "T0" } }];
    const result = addAllCombinations(colorAndSize, many, existing, productCap);
    expect(result).toEqual({
      cap: { max: MAX_VARIANTS, source: "product" },
      kind: "over_cap",
      total: 54,
    });
    expect(overCapMessage(54, productCap)).toBe(
      "Seriam 54 combinações e o limite é 50 por produto. Nenhuma foi adicionada."
    );
  });

  it("writes the thousands with a dot in the over-cap message", () => {
    expect(overCapMessage(1234, { max: 1000, source: "product" })).toBe(
      "Seriam 1.234 combinações e o limite é 1.000 por produto. Nenhuma foi adicionada."
    );
    expect(overCapMessage(1234, { max: 1280, source: "plan" })).toBe(
      "Seriam 1.234 combinações e seu plano deixa este produto com até 1.280. Nenhuma foi adicionada."
    );
  });

  it("fits exactly at the cap", () => {
    const fifty = productOptionValues({
      color: Array.from({ length: 5 }, (_, index) => `Cor ${index}`).join("\n"),
      model: "",
      size: Array.from({ length: 10 }, (_, index) => `T${index}`).join("\n"),
    });
    const result = addAllCombinations(colorAndSize, fifty, [], productCap);
    expect(result.kind === "added" && result.variants.length).toBe(50);
  });

  it("caps by the room of the plan, counting the default variant the configuration replaces", () => {
    const plan = (variants: number | null, used: number) =>
      combinationCap(
        planRoom({
          limits: { goals: 1, images: 50, variants },
          usage: { goals: 0, images: 0, variants: used },
        })
      );
    expect(plan(50, 40)).toEqual({ max: 11, source: "plan" });
    expect(plan(50, 50)).toEqual({ max: 1, source: "plan" });
    expect(plan(50, 70)).toEqual({ max: 1, source: "plan" });
    expect(plan(2000, 10)).toEqual({ max: MAX_VARIANTS, source: "product" });
    expect(plan(50, 1)).toEqual({ max: MAX_VARIANTS, source: "product" });
    expect(plan(50, 2)).toEqual({ max: 49, source: "plan" });
    expect(plan(null, 900)).toEqual({ max: MAX_VARIANTS, source: "product" });
    expect(combinationCap(null)).toEqual({
      max: MAX_VARIANTS,
      source: "product",
    });

    const cap = plan(50, 40);
    const result = addAllCombinations(colorAndSize, values, [], cap);
    expect(result).toEqual({ cap, kind: "over_cap", total: 12 });
    expect(overCapMessage(12, cap)).toBe(
      "Seriam 12 combinações e seu plano deixa este produto com até 11. Nenhuma foi adicionada."
    );
  });

  it("only returns a new draft: the list it was given is not changed (nothing is saved before Salvar)", () => {
    const existing = [{ values: { color: "Preta", size: "P" } }];
    const frozen = Object.freeze([...existing]);
    const result = addAllCombinations(
      colorAndSize,
      values,
      frozen as never,
      productCap
    );
    expect(frozen).toEqual(existing);
    expect(result.kind === "added" && result.variants).not.toBe(frozen);
  });

  it("counts without listing: a million combinations pasted are counted, refused and never built", () => {
    const hundred = Array.from({ length: 100 }, (_, n) => `V${n}`).join("\n");
    const huge = productOptionValues({
      color: hundred,
      model: hundred,
      size: hundred,
    });
    const all = selectedOptionNames(["color", "model", "size"]);
    expect(missingCombinationCount(all, huge, [])).toBe(1_000_000);
    expect(addAllCombinations(all, huge, [], productCap)).toEqual({
      cap: productCap,
      kind: "over_cap",
      total: 1_000_000,
    });
  });

  it("counts a listed row only when its values are among the typed ones, in any case", () => {
    expect(
      missingCombinationCount(colorAndSize, values, [
        { values: { color: "PRETA", size: "gg" } },
        // a value that left the textarea: the row is not one of the combinations
        { values: { color: "Verde", size: "P" } },
        { values: { color: "Azul", size: "" } },
      ])
    ).toBe(11);
  });

  it("names the count it adds on the button", () => {
    expect(addAllCombinationsLabel(12)).toBe(
      "Adicionar todas as combinações (12)"
    );
    expect(addAllCombinationsLabel(1234)).toBe(
      "Adicionar todas as combinações (1.234)"
    );
    expect(addAllCombinationsLabel(0)).toBe("Adicionar todas as combinações");
  });

  it("has nothing to list without a ready option", () => {
    expect(missingCombinations([], values, [])).toEqual([]);
    expect(
      validateVariantDrafts(
        ["color"],
        productOptionValues({ color: "Azul\nazul", model: "", size: "" }),
        []
      ).canGenerate
    ).toBe(false);
    expect(validateVariantDrafts(colorAndSize, values, []).canGenerate).toBe(
      true
    );
  });
});
