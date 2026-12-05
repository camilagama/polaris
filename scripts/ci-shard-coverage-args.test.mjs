import { spawnSync } from "node:child_process";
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

  it("lets a complete set of arguments past the check, to read the plan", () => {
    const result = run([
      "--plan",
      "plan.json",
      "--reports",
      "reports",
      "--list",
      "pwa=list.json",
    ]);
    expect(result.stderr).not.toContain("are needed");
    expect(result.status).toBe(1);
  });
});
