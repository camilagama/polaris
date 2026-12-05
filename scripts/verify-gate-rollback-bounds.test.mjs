import { describe, expect, it } from "vitest";
import {
  bareRollbackLines,
  gateRollbackProblems,
  LIST_FILE,
} from "./verify-gate-rollback.mjs";

const FILE = "packages/db/scripts/old-gate.ts";

const bare = (count) =>
  [
    "export async function gate(client) {",
    ...Array.from({ length: count }, () => '  await client.query("ROLLBACK");'),
    "}",
    "",
  ].join("\n");

describe("a listed file that has fewer bare ROLLBACKs than the list says", () => {
  it("is asked to lower the entry, and is not sent to lines the PR does not have to touch", () => {
    expect(
      gateRollbackProblems(
        { [FILE]: bare(1) },
        { [FILE]: { count: 2, reason: "r" } }
      )
    ).toEqual([
      `${FILE}: 1 ROLLBACK solto em query( ou em invólucro dele e a lista de ${LIST_FILE} diz 2. Baixe a entrada para 1 (ou tire-a, se for 0) no mesmo PR.`,
    ]);
  });

  it("still names the lines when the file has more than the list accepts", () => {
    const [problem] = gateRollbackProblems(
      { [FILE]: bare(3) },
      { [FILE]: { count: 1, reason: "r" } }
    );

    expect(problem).toContain(`${FILE} (linhas 2, 3, 4): 3 ROLLBACK solto`);
    expect(problem).toContain("aceita 1");
  });
});

describe("bareRollbackLines: the order of the lines", () => {
  it("lists them in ascending order when an outer call finds its literal after the inner one", () => {
    const source = [
      "await outer(",
      '  inner("ROLLBACK"),',
      '  "ROLLBACK"',
      ");",
      "",
    ].join("\n");

    expect(bareRollbackLines(source)).toEqual([2, 3]);
  });
});
