import { describe, expect, it } from "vitest";
import {
  GOAL_KIND_OPTIONS,
  type GoalDraft,
  goalKindHint,
  newGoalDraft,
  parseGoalTarget,
  validateGoalDraft,
} from "./goal-model";

function draft(overrides: Partial<GoalDraft> = {}): GoalDraft {
  return { ...newGoalDraft("2026-10"), target: "1.500,50", ...overrides };
}

const TODAY = "2028-12-31";

const moneyKinds = ["net_sales", "operating_result"] as const;

const moneyErrors = [
  ["empty", "", "Informe o valor da meta."],
  [
    "invalid",
    "abc",
    "Use apenas números, por exemplo 1500, 1.500,50 ou 1500,5.",
  ],
  ["negative", "-5", "O valor da meta não pode ser negativo."],
  ["not_positive", "0", "O valor da meta precisa ser maior que zero."],
  ["too_large", "1000000000000", "O valor da meta é grande demais."],
  ["too_many_decimals", "10,001", "Use no máximo duas casas decimais."],
] as const;

describe("parseGoalTarget: money targets", () => {
  it.each(
    moneyKinds.flatMap((kind) =>
      moneyErrors.map(([code, text, message]) => [kind, code, text, message])
    )
  )("%s / %s (%j) says its own sentence", (kind, _code, text, message) => {
    expect(parseGoalTarget(kind as (typeof moneyKinds)[number], text)).toEqual({
      error: message,
      ok: false,
    });
  });

  it("keeps the six sentences different from each other", () => {
    const messages = moneyErrors.map(([, text]) => {
      const result = parseGoalTarget("net_sales", text);
      return result.ok ? null : result.error;
    });
    expect(messages.every((message) => message !== null)).toBe(true);
    expect(new Set(messages).size).toBe(6);
  });
});

describe("parseGoalTarget: sale count", () => {
  it.each([
    ["empty", "", "Informe o valor da meta."],
    ["not a whole number", "1,5", "Use só números inteiros, por exemplo 50."],
    ["zero", "0", "O valor da meta precisa ser maior que zero."],
    [
      "above the ceiling",
      "1000001",
      "O valor da meta é de no máximo 1.000.000 vendas.",
    ],
  ])("%s (%j) says its own sentence", (_name, text, message) => {
    expect(parseGoalTarget("sale_count", text)).toEqual({
      error: message,
      ok: false,
    });
  });

  it("does not borrow the money sentences", () => {
    const result = parseGoalTarget("sale_count", "1,5");
    expect(result).toEqual({
      error: "Use só números inteiros, por exemplo 50.",
      ok: false,
    });
    expect(parseGoalTarget("net_sales", "1,5")).toMatchObject({ ok: true });
  });
});

describe("validateGoalDraft: field messages", () => {
  it("says the start date is not valid", () => {
    const result = validateGoalDraft(draft({ startsOn: "2026-02-30" }), TODAY);
    expect(result.errors.startsOn).toBe("Informe uma data de início válida.");
    expect(result.input).toBeNull();
  });

  it("says the end date is not valid", () => {
    const result = validateGoalDraft(draft({ endsOn: "2026-02-30" }), TODAY);
    expect(result.errors.endsOn).toBe("Informe uma data de término válida.");
    expect(result.input).toBeNull();
  });

  it("asks to choose what the goal measures", () => {
    const result = validateGoalDraft(
      draft({ kind: "revenue" as unknown as GoalDraft["kind"] }),
      TODAY
    );
    expect(result.errors.kind).toBe("Escolha o que a meta mede.");
    expect(result.input).toBeNull();
  });
});

describe("what each measure says on the form", () => {
  it("writes the sentence of the three measures, in the order offered", () => {
    expect(
      GOAL_KIND_OPTIONS.map(({ hint, key, label }) => ({ hint, key, label }))
    ).toEqual([
      {
        hint: "Soma das vendas confirmadas menos descontos e devoluções, como no cartão “Vendas líquidas”.",
        key: "net_sales",
        label: "Vendas líquidas",
      },
      {
        hint: "Estimativa, como no cartão “Resultado estimado”: não é lucro líquido nem dinheiro já recebido.",
        key: "operating_result",
        label: "Resultado estimado",
      },
      {
        hint: "Quantidade de vendas confirmadas no período, como no cartão “Vendas”.",
        key: "sale_count",
        label: "Número de vendas",
      },
    ]);
  });

  it("reads each sentence through goalKindHint, and is empty for an unknown measure", () => {
    for (const option of GOAL_KIND_OPTIONS) {
      expect(goalKindHint(option.key)).toBe(option.hint);
    }
    expect(new Set(GOAL_KIND_OPTIONS.map((option) => option.hint)).size).toBe(
      3
    );
    expect(goalKindHint("revenue" as unknown as GoalDraft["kind"])).toBe("");
  });
});
