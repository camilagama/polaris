import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bareRollbackLines } from "./verify-gate-rollback.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-gate-rollback.mjs", import.meta.url)
);
// the child reads the whole tree; a loaded runner can pass the default 5 s
const REPOSITORY_WALK_TIMEOUT_MS = 30_000;

describe("statements and wrappers that still send a ROLLBACK", () => {
  it.each([
    'await a.query("ABORT WORK");',
    'await a.query("abort transaction;");',
    'await client.statement("rollback");',
    'await doSql("rollback");',
    'await queryUnexpected("ROLLBACK");',
    'await autoRejectedSql("ROLLBACK");',
  ])("counts %s", (source) => {
    expect(bareRollbackLines(source)).toEqual([1]);
  });

  it("goes on reading after a call the scanner cannot close", () => {
    // the scanner takes the `/` after `)` for a division, so the `(` of the regex stays in the code
    const source = [
      "await withClient(async (client) => {",
      "  if (ready) /[(]/.test(name);",
      '  await client.query("ROLLBACK");',
      "});",
    ].join("\n");

    expect(bareRollbackLines(source)).toEqual([3]);
  });
});

describe("the command of the check", () => {
  it(
    "reads this repository when no folder is given",
    () => {
      const child = spawnSync(process.execPath, [SCRIPT], {
        encoding: "utf8",
      });

      expect(child.stderr).toBe("");
      expect(child.stdout).toContain(
        "Nenhum ROLLBACK solto novo em gate de banco."
      );
      expect(child.status).toBe(0);
    },
    REPOSITORY_WALK_TIMEOUT_MS
  );
});
