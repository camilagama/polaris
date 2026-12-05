import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(
  new URL("./ci-shard-coverage.mjs", import.meta.url)
);

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
}

describe("the arguments of the coverage guard", () => {
  it.each([
    ["none", []],
    ["only the plan", ["--plan", "plan.json"]],
    ["only the reports", ["--reports", "reports"]],
    ["only a list", ["--list", "pwa=list.json"]],
    [
      "the plan and the reports, no list",
      ["--plan", "plan.json", "--reports", "reports"],
    ],
    [
      "the plan and a list, no reports",
      ["--plan", "plan.json", "--list", "pwa=list.json"],
    ],
    [
      "the reports and a list, no plan",
      ["--reports", "reports", "--list", "pwa=list.json"],
    ],
  ])(
    "refuses %s, with the guard's own message and a failing exit",
    (_, args) => {
      const result = run(args);
      expect(result.stderr).toBe(
        "--plan, --reports and at least one --list are needed\n"
      );
      expect(result.status).toBe(1);
    }
  );

  it("refuses an argument it does not know", () => {
    const result = run(["--shard", "1"]);
    expect(result.stderr).toBe("unknown argument --shard\n");
    expect(result.status).toBe(1);
  });

  it("refuses an option left without its value", () => {
    const result = run(["--plan"]);
    expect(result.stderr).toBe("--plan needs a value\n");
    expect(result.status).toBe(1);
  });

  it("lets a complete set of arguments past the check, to fail reading the plan", () => {
    const folder = mkdtempSync(join(tmpdir(), "shard-coverage-args-"));
    try {
      const plan = join(folder, "plan.json");
      const result = run([
        "--plan",
        plan,
        "--reports",
        join(folder, "reports"),
        "--list",
        `pwa=${join(folder, "list.json")}`,
      ]);
      expect(result.stderr).toContain("ENOENT");
      expect(result.stderr).toContain(plan);
      expect(result.status).toBe(1);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });
});
