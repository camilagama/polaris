import { describe, expect, it } from "vitest";
import {
  type FilterField,
  type FilterRule,
  removeRule,
  ruleText,
  setRule,
  visibleRules,
} from "@/ui/filter-bar-model";

/**
 * The cases of the filter bar's rules that `filter-bar.test.tsx` and the screens' filter tests leave to chance: a field
 * that is in the list twice or no longer exists, the rule a pill hands back to its editor, and the range a `setRule`
 * keeps. Each one fails when the rule it names is broken.
 */
const FIELDS: FilterField[] = [
  { id: "periodo", label: "Período", today: "2026-10-24", type: "date-range" },
  {
    id: "situacao",
    label: "Situação",
    options: [
      { label: "Paga", value: "paga" },
      { label: "Cancelada", value: "cancelada" },
    ],
    type: "select",
  },
  { id: "cliente", label: "Cliente", type: "text" },
  {
    id: "arquivados",
    label: "Incluir arquivados",
    pillText: "Arquivados incluídos",
    type: "toggle",
  },
];

const RANGE = { from: "2026-10-01", to: "2026-10-24" };
const PERIOD: FilterRule = { fieldId: "periodo", value: RANGE };
const PAID: FilterRule = { fieldId: "situacao", value: "paga" };
const ANA: FilterRule = { fieldId: "cliente", value: "Ana" };
const BETO: FilterRule = { fieldId: "cliente", value: "Beto" };
const ORPHAN: FilterRule = { fieldId: "sumiu", value: "x" };

describe("visibleRules: a regra que volta é a da lista", () => {
  it("cada item traz a regra como a tela a guardou, com o texto da pílula ao lado", () => {
    const shown = visibleRules(FIELDS, [PERIOD, ANA]);
    expect(shown[0]?.rule).toBe(PERIOD);
    expect(shown[1]?.rule).toBe(ANA);
    expect(shown[1]?.field).toBe(FIELDS[2]);
    expect(shown.map((item) => item.text)).toEqual(["01/10 a 24/10", "Ana"]);
  });

  it("de dois repetidos que servem, fica o primeiro", () => {
    const shown = visibleRules(FIELDS, [ANA, BETO]);
    expect(shown.map((item) => item.rule)).toEqual([ANA]);
  });

  it("um repetido que não serve não esconde o que serve depois dele", () => {
    const stale: FilterRule = { fieldId: "situacao", value: "devolvida" };
    const shown = visibleRules(FIELDS, [stale, PAID, PERIOD]);
    expect(shown.map((item) => item.rule)).toEqual([PAID, PERIOD]);
  });

  it("campo que sumiu e valor que não cabe saem sem mexer na ordem dos demais", () => {
    const shown = visibleRules(FIELDS, [
      ANA,
      ORPHAN,
      { fieldId: "periodo", value: { from: "2026-10-24", to: "2026-10-01" } },
      PAID,
      { fieldId: "arquivados", value: "off" },
      PERIOD,
    ]);
    expect(shown.map((item) => item.rule)).toEqual([ANA, PAID, PERIOD]);
  });
});

describe("setRule: o que fica na lista", () => {
  it("o período entra como os dois dias que a tela deu", () => {
    expect(setRule(FIELDS, [ANA], "periodo", RANGE)).toEqual([ANA, PERIOD]);
    expect(
      setRule(FIELDS, [PERIOD], "periodo", {
        from: "2026-09-01",
        to: "2026-09-30",
      })
    ).toEqual([
      { fieldId: "periodo", value: { from: "2026-09-01", to: "2026-09-30" } },
    ]);
  });

  it("campo que não existe tira a regra órfã dele e não acrescenta nada", () => {
    expect(setRule(FIELDS, [ANA, ORPHAN, PAID], "sumiu", "y")).toEqual([
      ANA,
      PAID,
    ]);
    expect(setRule(FIELDS, [ANA, ORPHAN], "sumiu", null)).toEqual([ANA]);
  });
});

describe("removeRule: todas as ocorrências do campo", () => {
  it("tira o campo repetido por inteiro e deixa os outros na ordem", () => {
    expect(removeRule([ANA, PAID, BETO, PERIOD], "cliente")).toEqual([
      PAID,
      PERIOD,
    ]);
  });
});

describe("ruleText: o texto da regra do campo", () => {
  it("campo ausente dá texto vazio", () => {
    expect(ruleText([ANA, PAID], "periodo")).toBe("");
    expect(ruleText([], "cliente")).toBe("");
  });

  it("valor de texto volta como está", () => {
    expect(ruleText([{ fieldId: "cliente", value: "abc" }], "cliente")).toBe(
      "abc"
    );
  });

  it("valor de período não é texto e dá vazio", () => {
    expect(ruleText([PERIOD], "periodo")).toBe("");
  });

  it("com regras de campos diferentes pega a do campo pedido", () => {
    expect(ruleText([PERIOD, PAID, ANA], "situacao")).toBe("paga");
    expect(ruleText([PERIOD, PAID, ANA], "cliente")).toBe("Ana");
  });
});
