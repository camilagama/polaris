import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function plant(base, file, source) {
  mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
  writeFileSync(path.join(base, file), source);
}

// The gate always reads its real list, so a tree with no problem is the one that matches it exactly.
export function plantListedTree(base, list, line) {
  for (const [file, { count }] of Object.entries(list)) {
    plant(base, file, line.repeat(count));
  }
}

export function runOn(script, base) {
  return spawnSync(process.execPath, [script, base], { encoding: "utf8" });
}
