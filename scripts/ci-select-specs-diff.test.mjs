import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { selectionForRun, selectSpecs } from "./ci-select-specs.mjs";
import { gitEnvironment } from "./exact-count-list.mjs";

const SCRIPT = fileURLToPath(new URL("./ci-select-specs.mjs", import.meta.url));
const MAPPED = "apps/web/src/help/help-page.tsx";

describe("--diff num repositório de verdade", () => {
  let repo;

  const env = () => ({
    ...gitEnvironment(),
    CI_FULL: "false",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_EVENT_NAME: "pull_request",
  });

  const git = (...args) => {
    const result = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args],
      { cwd: repo, encoding: "utf8", env: env() }
    );
    expect(result.status, result.stderr).toBe(0);
  };

  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  };

  const commit = () => {
    git("add", "--all");
    git("commit", "--quiet", "--message", "c");
  };

  const selectLastCommit = () => {
    const result = spawnSync(
      process.execPath,
      [SCRIPT, "--diff", "HEAD^1", "HEAD"],
      { cwd: repo, encoding: "utf8", env: env() }
    );
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };

  beforeEach(() => {
    repo = mkdtempSync(path.join(tmpdir(), "ci-select-diff-"));
    git("init", "--quiet");
  });

  afterEach(() => {
    rmSync(repo, { force: true, recursive: true });
  });

  it("seleciona pelo que mudou entre a base e o head, nesta ordem", () => {
    write(MAPPED, "um\n");
    commit();
    write(MAPPED, "dois\n");
    commit();
    const result = selectLastCommit();
    expect(result).toEqual(selectSpecs([MAPPED]));
    expect(result.full).toBe(false);
    expect(result.specs.length).toBeGreaterThan(0);
  });

  it("um arquivo renomeado conta também pelo caminho antigo", () => {
    write("apps/web/src/main.tsx", "o mesmo conteúdo\n".repeat(20));
    commit();
    unlinkSync(path.join(repo, "apps/web/src/main.tsx"));
    write("docs/nota.md", "o mesmo conteúdo\n".repeat(20));
    commit();
    const result = selectLastCommit();
    expect(result.full).toBe(true);
    expect(result.motivo).toContain("apps/web/src/main.tsx");
  });
});

describe("a execução completa vale mesmo com o diff legível", () => {
  const narrow = (env) =>
    selectionForRun({
      base: "a",
      changed: () => [MAPPED],
      env,
      head: "b",
    });

  it("um PR comum estreita a seleção", () => {
    expect(narrow({}).full).toBe(false);
  });

  it.each([
    [{ CI_FULL: "true" }, "execução completa pedida"],
    [{ GITHUB_EVENT_NAME: "workflow_dispatch" }, "execução completa pedida"],
    [{ GITHUB_EVENT_NAME: "push" }, "push na main"],
  ])("%o roda a suíte toda", (env, motivo) => {
    const result = narrow(env);
    expect(result).toMatchObject({ full: true, specs: [] });
    expect(result.motivo).toContain(motivo);
  });
});

describe("o que não está no mapa não vira seleção vazia", () => {
  it.each([
    "apps/web/e2e-pwa/outro.e2e.ts-snapshots/tela.png",
    "packages/db/scripts/fora-das-pastas.e2e.ts",
  ])("%s roda a suíte toda", (file) => {
    const result = selectSpecs([file]);
    expect(result).toMatchObject({ full: true, specs: [] });
    expect(result.motivo).toContain("fora do mapa");
  });

  it("o glob do mapa casa o caminho até o fim", () => {
    const options = {
      map: [{ code: ["a/x.ts"], specs: ["apps/web/e2e/um.e2e.ts"] }],
      specFiles: ["apps/web/e2e/um.e2e.ts"],
    };
    expect(selectSpecs(["a/x.ts"], options).full).toBe(false);
    expect(selectSpecs(["a/x.tsx"], options).full).toBe(true);
  });
});
