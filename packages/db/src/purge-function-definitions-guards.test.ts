import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PURGE_FUNCTIONS,
  type PurgeFunctionName,
  purgeFunctionDifferences,
} from "./purge-function-definitions";

const BODY_DELIMITER = "$function$";
const drizzleDirectory = new URL("../drizzle/", import.meta.url);
const migrations = readdirSync(drizzleDirectory)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(new URL(file, drizzleDirectory), "utf8"));

function lastDefinition(name: PurgeFunctionName): string {
  const header = new RegExp(
    `CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\(`,
    "g"
  );
  let definition = "";
  for (const sql of migrations) {
    for (const match of sql.matchAll(header)) {
      const open = sql.indexOf(BODY_DELIMITER, match.index);
      const close = sql.indexOf(BODY_DELIMITER, open + BODY_DELIMITER.length);
      definition = sql.slice(match.index, close + BODY_DELIMITER.length);
    }
  }
  return definition;
}

const live = Object.fromEntries(
  PURGE_FUNCTIONS.map((name) => [name, lastDefinition(name)])
) as Record<PurgeFunctionName, string>;

/** The differences after one change to a live function; the change has to reach the text. */
function differencesAfter(
  name: PurgeFunctionName,
  target: string | RegExp,
  replacement: string
) {
  const changed = live[name].replace(target, replacement);
  expect(changed).not.toBe(live[name]);
  return purgeFunctionDifferences({ ...live, [name]: changed });
}

const BODY_START = `AS ${BODY_DELIMITER}`;

describe("a guarda das funções de purge recusa o que apagaria ou guardaria dado a mais", () => {
  it.each([
    "schedule_closed_organization_purges",
    "count_purges_held_back",
  ] as const)("%s não pode truncar tabela", (name) => {
    expect(
      differencesAfter(
        name,
        BODY_START,
        `${BODY_START}\n  TRUNCATE public.sales;`
      )
    ).toContain(`${name}: it deletes, truncates or runs dynamic SQL`);
  });

  it.each([
    "schedule_closed_organization_purges",
    "count_purges_held_back",
  ] as const)("%s não pode rodar SQL dinâmico", (name) => {
    expect(
      differencesAfter(name, BODY_START, `${BODY_START}\n  EXECUTE statement;`)
    ).toContain(`${name}: it deletes, truncates or runs dynamic SQL`);
  });

  it.each(["pg_catalog.make_interval(days => 1)", "'1 day'::interval"])(
    "o agendamento automático não pode adiantar a data com %s, que a guarda não compara",
    (period) => {
      expect(
        differencesAfter(
          "schedule_closed_organization_purges",
          BODY_START,
          `${BODY_START}\n  due := due - ${period};`
        )
      ).toEqual([
        "schedule_closed_organization_purges: a period written as ::interval or make_interval is not compared",
      ]);
    }
  );

  it("o purge que monta o DELETE e não o executa é recusado: nada seria apagado", () => {
    expect(
      differencesAfter(
        "purge_organization_data",
        "EXECUTE pg_catalog.format",
        "statement := pg_catalog.format"
      )
    ).toEqual(["purge_organization_data: it must have exactly one EXECUTE"]);
  });

  it("o purge que passa a filtrar pelo prazo do encerramento é recusado", () => {
    expect(
      differencesAfter(
        "purge_organization_data",
        "BEGIN",
        "BEGIN\n  UPDATE public.support_cases SET context = NULL WHERE opened_at < pg_catalog.now() - interval '90 days';"
      )
    ).toEqual([
      "purge_organization_data: it must count the closure period of 90 days 0 time(s)",
    ]);
  });

  it("o purge que deixa de guardar uma chave do fato de cobrança é recusado: o registro fiscal perderia o valor", () => {
    expect(
      differencesAfter("purge_organization_data", "'amount', ", "")
    ).toEqual([
      "purge_organization_data: kept_fact_keys differs from PURGE_BILLING_FACT_KEYS (extra [], missing [amount])",
    ]);
  });

  it("um comentário de bloco dentro de uma lista não a torna ilegível", () => {
    expect(
      differencesAfter(
        "purge_organization_data",
        "'amount', ",
        "'amount', /* o registro fiscal */ "
      )
    ).toEqual([]);
  });
});
