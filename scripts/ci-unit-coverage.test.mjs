import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHECKS_NAME,
  jobBlock,
  main,
  reportPath,
  runOf,
  BUILT_TEST_FILES,
  STATIC_STEPS,
  WORKERD_FILE,
  workflowProblems,
} from "./ci-unit-coverage.mjs";

const STEP_SPLIT = /\n(?= {6}- )/;
const STEP_ENV = /^ {10}E2E_REQUIRE_BUNDLES: "(.*)"$/m;
const BROKEN_REPORT = /relatório do shard 2 (vazio|ilegível)/;

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const workflow = readFileSync(
  path.join(root, ".github/workflows/ci.yml"),
  "utf8"
);

/** A workflow expression, written without a template placeholder in a plain string. */
const expression = (inner) => ["$", "{{ ", inner, " }}"].join("");

/** The text with `from` replaced once; a plant that matches nothing would test nothing, so it throws. */
function plant(text, from, to) {
  if (!text.includes(from)) {
    throw new Error(`plant did not match: ${from}`);
  }
  return text.replace(from, () => to);
}

function stepOf(job, name) {
  const step = (jobBlock(workflow, job) ?? "")
    .split(STEP_SPLIT)
    .find((text) => text.includes(`name: ${name}\n`));
  if (step === undefined) {
    throw new Error(`ci.yml: job ${job} has no step named ${name}`);
  }
  return step;
}

describe("a guarda de cobertura dos shards", () => {
  let dir;
  let repo;
  const files = [
    "apps/web/src/a.test.ts",
    "packages/domain/src/b.test.ts",
    "scripts/c.test.mjs",
    WORKERD_FILE,
  ];

  const absolute = (file) => path.join(repo, file);
  const report = (names, extra = {}) => ({
    numPendingTests: 0,
    numTodoTests: 0,
    numTotalTests: names.length * 2,
    testResults: names.map((name) => ({
      assertionResults: [
        { fullName: `${name} roda`, status: "passed" },
        { fullName: `${name} pula`, status: "skipped" },
      ],
      name: absolute(name),
    })),
    ...extra,
  });

  function write(
    shards,
    list = files.map((file) => ({ file: absolute(file) }))
  ) {
    writeFileSync(path.join(dir, "list.json"), JSON.stringify(list));
    for (const [shard, content] of Object.entries(shards)) {
      const file = reportPath(path.join(dir, "reports"), shard);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        typeof content === "string" ? content : JSON.stringify(content)
      );
    }
  }

  function run(shards = 3) {
    const lines = [];
    const status = main(
      [
        "--list",
        path.join(dir, "list.json"),
        "--reports",
        path.join(dir, "reports"),
        "--shards",
        String(shards),
        "--root",
        repo,
      ],
      (line) => lines.push(line)
    );
    return { output: lines.join("\n"), status };
  }

  const green = () => ({
    1: report([files[0], files[3]]),
    2: report([files[1]]),
    3: report([files[2]]),
  });

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ci-unit-coverage-"));
    repo = path.join(dir, "repo");
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  it("passa quando a união dos shards é a lista, e diz os números", () => {
    write(green());
    const { output, status } = run();
    expect(status).toBe(0);
    expect(output).toContain(
      `total da lista 4, união dos shards 4, faltando 0, repetidos 0, testes 8, ${WORKERD_FILE} presente`
    );
    expect(output).toContain("shard 1/3: 2 arquivos, 4 testes");
    expect(output).toContain("scripts/c.test.mjs > scripts/c.test.mjs pula");
    expect(output).not.toContain("::error::");
  });

  it("reprova o relatório do shard 2 ausente", () => {
    const { 2: _absent, ...shards } = green();
    write(shards);
    const { output, status } = run();
    expect(status).toBe(1);
    expect(output).toContain("relatório do shard 2 ausente");
    expect(output).toContain(
      "arquivo da lista que nenhum shard rodou: packages/domain/src/b.test.ts"
    );
  });

  it("reprova um arquivo da lista que nenhum shard rodou", () => {
    write({ ...green(), 2: report([files[0]]), 3: report([files[2]]) });
    const { output, status } = run();
    expect(status).toBe(1);
    expect(output).toContain(
      "arquivo da lista que nenhum shard rodou: packages/domain/src/b.test.ts"
    );
  });

  it("reprova um arquivo repetido em dois shards e no mesmo shard", () => {
    write({ ...green(), 2: report([files[1], files[2]]) });
    const across = run();
    expect(across.status).toBe(1);
    expect(across.output).toContain(
      "arquivo repetido: scripts/c.test.mjs (shards 2, 3)"
    );
    expect(across.output).toContain("repetidos 1");

    write({ ...green(), 3: report([files[2], files[2]]) });
    const within = run();
    expect(within.status).toBe(1);
    expect(within.output).toContain(
      "arquivo repetido: scripts/c.test.mjs (shards 3, 3)"
    );
  });

  it("reprova um relatório vazio, ilegível ou sem testResults", () => {
    for (const broken of [report([]), "{", {}]) {
      write({ ...green(), 2: broken });
      const { output, status } = run();
      expect(status).toBe(1);
      expect(output).toMatch(BROKEN_REPORT);
    }
  });

  it("reprova a lista ausente, vazia ou com arquivo que nenhum shard tem", () => {
    write(green(), []);
    expect(run().output).toContain("a lista completa está vazia");

    rmSync(path.join(dir, "list.json"));
    const absent = run();
    expect(absent.status).toBe(1);
    expect(absent.output).toContain("lista completa ausente");

    write(green(), [
      ...files.map((file) => ({ file: absolute(file) })),
      { file: absolute("apps/web/src/novo.test.ts") },
    ]);
    expect(run().output).toContain(
      "arquivo da lista que nenhum shard rodou: apps/web/src/novo.test.ts"
    );
  });

  it("reprova arquivo rodado que a lista não tem e arquivo fora da raiz", () => {
    write({
      ...green(),
      3: report([files[2], "scripts/extra.test.mjs"]),
    });
    const extra = run();
    expect(extra.status).toBe(1);
    expect(extra.output).toContain(
      "arquivo rodado que a lista não tem: scripts/extra.test.mjs (shard 3)"
    );

    const outside = report([files[2]]);
    outside.testResults.push({
      assertionResults: [],
      name: "/outro/lugar/x.test.ts",
    });
    write({ ...green(), 3: outside });
    expect(run().output).toContain(
      "shard 3: /outro/lugar/x.test.ts está fora da raiz"
    );
  });

  it("reprova a lista e a união sem o arquivo do admin-workerd, mesmo iguais", () => {
    const withoutWorkerd = files.slice(0, 3);
    write(
      {
        1: report([files[0]]),
        2: report([files[1]]),
        3: report([files[2]]),
      },
      withoutWorkerd.map((file) => ({ file: absolute(file) }))
    );
    const { output, status } = run();
    expect(status).toBe(1);
    expect(output).toContain(`a lista não tem ${WORKERD_FILE}`);
    expect(output).toContain(`nenhum shard rodou ${WORKERD_FILE}`);
    expect(output).toContain(`${WORKERD_FILE} ausente`);
  });

  it("reprova o arquivo do admin-workerd presente sem nenhum teste aprovado", () => {
    const skippedOnly = report([files[0], files[3]]);
    skippedOnly.testResults[1].assertionResults = [
      { fullName: "workerd pula", status: "skipped" },
    ];
    write({ ...green(), 1: skippedOnly });
    const { output, status } = run();
    expect(status).toBe(1);
    expect(output).toContain(`nenhum teste de ${WORKERD_FILE} passou`);
    expect(output).toContain(`${WORKERD_FILE} ausente`);
  });

  it("reprova um shard além do número esperado (matriz maior que --shards)", () => {
    write({
      1: report([files[0], files[3]]),
      2: report([files[1]]),
      3: report([files[2]]),
      4: report([files[2]]),
    });
    const { output, status } = run();
    expect(status).toBe(1);
    expect(output).toContain("relatório de um shard fora de 1..3: 4");
  });

  it("recusa argumentos faltando ou inválidos", () => {
    const lines = [];
    expect(main(["--list", "x"], (line) => lines.push(line))).toBe(1);
    expect(
      main(["--shards", "0", "--list", "x", "--reports", "y"], (line) =>
        lines.push(line)
      )
    ).toBe(1);
    expect(main(["--outro", "x"], (line) => lines.push(line))).toBe(1);
    expect(lines.join("\n")).toContain("uso:");
  });
});

describe("a divisão dos testes no ci.yml", () => {
  it("o ci.yml de hoje cumpre a forma", () => {
    expect(workflowProblems(workflow)).toEqual([]);
  });

  it("reprova matriz [1, 2] com /6, e matriz fora de 1..n", () => {
    const two = plant(workflow, "shard: [1, 2, 3, 4, 5, 6]", "shard: [1, 2]");
    expect(workflowProblems(two)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("o nome do unit-tests não é"),
        "o comando do unit-tests não corta em 2 partes",
        "a guarda do agregador lê 6 shards, a matriz tem 2",
      ])
    );
    const gap = plant(
      workflow,
      "shard: [1, 2, 3, 4, 5, 6]",
      "shard: [1, 3, 4]"
    );
    expect(workflowProblems(gap)).toContain(
      "a matriz do unit-tests não é exatamente 1..n: [1,3,4]"
    );
  });

  it("reprova o número de shards diferente no nome, no comando ou na guarda", () => {
    const shard = expression("matrix.shard");
    expect(
      workflowProblems(
        plant(
          workflow,
          `Unit tests (shard ${shard}/6)`,
          `Unit tests (shard ${shard}/3)`
        )
      )
    ).toEqual([expect.stringContaining("o nome do unit-tests não é")]);
    expect(
      workflowProblems(
        plant(workflow, `--shard=${shard}/6`, `--shard=${shard}/3`)
      )
    ).toEqual(
      expect.arrayContaining(["o comando do unit-tests não corta em 6 partes"])
    );
    expect(
      workflowProblems(plant(workflow, "--shards 6", "--shards 3"))
    ).toEqual(["a guarda do agregador lê 3 shards, a matriz tem 6"]);
  });

  it("reprova filtro no comando dos shards e continue-on-error nos jobs da divisão", () => {
    const filtered = plant(
      workflow,
      "--outputFile.json=unit-tests-report/report.json",
      "--outputFile.json=unit-tests-report/report.json --project node"
    );
    expect(workflowProblems(filtered)).toEqual([
      expect.stringContaining("o comando do unit-tests mudou"),
    ]);
    for (const job of ["static-checks", "unit-tests", "checks"]) {
      const block = jobBlock(workflow, job);
      const lenient = plant(
        workflow,
        block,
        plant(
          block,
          "    runs-on:",
          "    continue-on-error: true\n    runs-on:"
        )
      );
      expect(workflowProblems(lenient)).toEqual([
        `o job ${job} tem continue-on-error`,
      ]);
    }
  });

  it("reprova o agregador sem always(), sem os dois needs ou com outro nome", () => {
    const always = `\n    if: ${expression("always()")}\n`;
    expect(
      workflowProblems(
        plant(workflow, always, `\n    if: ${expression("!cancelled()")}\n`)
      )
    ).toEqual([
      "o agregador não roda com always(): um needs vermelho o deixaria pulado",
    ]);
    expect(workflowProblems(plant(workflow, always, "\n"))).toHaveLength(1);
    expect(
      workflowProblems(
        plant(
          workflow,
          "needs: [static-checks, unit-tests]",
          "needs: [static-checks]"
        )
      )
    ).toEqual(["o agregador não depende de static-checks e unit-tests"]);
    expect(
      workflowProblems(plant(workflow, `name: ${CHECKS_NAME}`, "name: Checks"))
    ).toEqual([`o agregador não se chama ${CHECKS_NAME}`]);
  });

  it("reprova passo estático que sumiu, mudou de comando, de condição ou de ordem", () => {
    const block = jobBlock(workflow, "static-checks");
    const swap = (from, to) =>
      workflowProblems(plant(workflow, block, plant(block, from, to)));
    expect(swap("- name: Knip\n", "- name: Knipe\n")).toEqual([
      "o static-checks não tem o passo Knip",
    ]);
    expect(
      swap("run: bun run typecheck", "run: bun run typecheck || true")
    ).toEqual(["o passo Typecheck mudou de comando"]);
    const lint = stepOf("static-checks", "Lint");
    expect(
      swap(
        lint,
        plant(
          lint,
          expression("!cancelled() && steps.install.outcome == 'success'"),
          expression("success()")
        )
      )
    ).toEqual(["o passo Lint mudou de condição"]);
    const format = stepOf("static-checks", "Format");
    expect(swap(`${lint}\n${format}`, `${format}\n${lint}`)).toEqual([
      "o passo Format saiu da ordem",
    ]);
    expect(STATIC_STEPS.map(([name]) => name)).toContain(
      "No offline lab in the production build"
    );
  });

  it("reprova a lista completa ausente e os passos novos com outra condição", () => {
    const block = jobBlock(workflow, "static-checks");
    const listStep = stepOf("static-checks", "List every unit test file");
    expect(
      workflowProblems(
        plant(workflow, block, plant(block, `\n${listStep}`, ""))
      )
    ).toEqual(["o static-checks não grava a lista completa dos testes"]);
    const condition = expression(
      "!cancelled() && steps.install.outcome == 'success'"
    );
    for (const name of [
      "Tests that read the build",
      "List every unit test file",
    ]) {
      const original = stepOf("static-checks", name);
      const changed = plant(original, condition, "false");
      expect(
        workflowProblems(
          plant(workflow, block, plant(block, original, changed))
        )
      ).toEqual([`o passo ${name} mudou de condição`]);
    }
  });

  it("reprova os testes que leem o build fora do job, antes do Build ou sem E2E_REQUIRE_BUNDLES", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    expect(
      workflowProblems(plant(workflow, block, plant(block, `\n${step}`, "")))
    ).toEqual([
      "o static-checks não roda os testes que leem o build depois do Build",
    ]);
    expect(
      workflowProblems(
        plant(
          workflow,
          block,
          plant(block, 'E2E_REQUIRE_BUNDLES: "1"', 'E2E_REQUIRE_BUNDLES: "0"')
        )
      )
    ).toEqual(["os testes que leem o build rodam sem E2E_REQUIRE_BUNDLES=1"]);
  });

  it("reprova a saída de qualquer um dos três arquivos do comando do passo", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    expect(BUILT_TEST_FILES).toEqual([
      "apps/admin/src/access-mock-confinement.test.ts",
      "apps/web/e2e-real/confinement.test.ts",
      "scripts/workerd-db-confinement.test.mjs",
    ]);
    for (const file of BUILT_TEST_FILES) {
      const changed = plant(step, ` ${file}`, "");
      expect(
        workflowProblems(plant(workflow, block, plant(block, step, changed)))
      ).toEqual([`os testes que leem o build não rodam ${file}`]);
    }
  });

  it("não aceita o arquivo só citado fora do comando do vitest", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    const file = "scripts/workerd-db-confinement.test.mjs";
    const changed = plant(
      plant(step, ` ${file}`, ""),
      "bun run test",
      `echo ${file}\n          bun run test`
    );
    expect(
      workflowProblems(plant(workflow, block, plant(block, step, changed)))
    ).toEqual([`os testes que leem o build não rodam ${file}`]);
  });

  it("não aceita o comando do vitest só num comentário ou num echo antes do comando real", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    const file = "scripts/workerd-db-confinement.test.mjs";
    const line = `bun run test --project node ${BUILT_TEST_FILES.join(" ")}`;
    for (const decoy of [`# ${line}`, `echo "${line}"`]) {
      const changed = plant(
        plant(step, ` ${file}`, ""),
        line.replace(` ${file}`, ""),
        `${decoy}\n          ${line.replace(` ${file}`, "")}`
      );
      expect(
        workflowProblems(plant(workflow, block, plant(block, step, changed)))
      ).toEqual([`os testes que leem o build não rodam ${file}`]);
    }
  });

  it("lê o comando do vitest partido com barra invertida no fim da linha", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    const [first, ...rest] = BUILT_TEST_FILES;
    const changed = plant(
      step,
      ` ${first} ${rest.join(" ")}`,
      ` ${first} \\\n            ${rest.join(" ")}`
    );
    expect(
      workflowProblems(plant(workflow, block, plant(block, step, changed)))
    ).toEqual([]);
  });

  it("exige o find ou o compgen antes do vitest: o echo da mensagem e o bloco depois do comando não valem", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    const command = `bun run test --project node ${BUILT_TEST_FILES.join(" ")}`;
    const lines = step.split("\n");
    const ifAt = lines.findIndex((line) => line.includes("find apps/web/dist"));
    const checkWeb = lines.slice(ifAt, ifAt + 4);
    const withoutFind = step
      .split("\n")
      .filter((line) => !line.includes("find apps/web/dist"))
      .join("\n");
    const movedAfter = plant(
      plant(step, `${checkWeb.join("\n")}\n`, ""),
      command,
      `${command}\n${checkWeb.join("\n")}`
    );
    const message = [
      "os testes que leem o build não conferem o pacote de apps/web/dist antes do vitest",
    ];
    for (const changed of [withoutFind, movedAfter]) {
      expect(
        workflowProblems(plant(workflow, block, plant(block, step, changed)))
      ).toEqual(message);
    }
  });

  it("reprova o passo sem a conferência do pacote de cada app antes do vitest", () => {
    const block = jobBlock(workflow, "static-checks");
    const step = stepOf("static-checks", "Tests that read the build");
    for (const app of ["admin", "web", "catalog"]) {
      const changed = step.split(`apps/${app}/dist`).join(`apps/${app}/other`);
      expect(
        workflowProblems(plant(workflow, block, plant(block, step, changed)))
      ).toEqual([
        `os testes que leem o build não conferem o pacote de apps/${app}/dist antes do vitest`,
      ]);
    }
  });
});

describe("o agregador Checks executado", () => {
  const script = () =>
    runOf(stepOf("checks", "Static checks and every shard passed"));

  const aggregate = (staticChecks, unitTests) =>
    spawnSync("bash", ["-e", "-c", script()], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        STATIC_CHECKS: staticChecks,
        UNIT_TESTS: unitTests,
      },
    }).status;

  it("passa só com os dois needs em success", () => {
    expect(aggregate("success", "success")).toBe(0);
  });

  it("reprova failure, cancelled ou skipped em qualquer needs", () => {
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      expect(aggregate(result, "success")).not.toBe(0);
      expect(aggregate("success", result)).not.toBe(0);
    }
  });
});

describe("o passo dos testes que leem o build", () => {
  let dir;
  const script = () =>
    runOf(stepOf("static-checks", "Tests that read the build"));

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ci-built-tests-"));
    mkdirSync(path.join(dir, "bin"));
    const bun = path.join(dir, "bin", "bun");
    writeFileSync(
      bun,
      '#!/bin/sh\necho "$E2E_REQUIRE_BUNDLES $*" > "$PWD/bun-called"\n'
    );
    chmodSync(bun, 0o755);
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  const step = () =>
    spawnSync("bash", ["-e", "-c", script()], {
      cwd: dir,
      encoding: "utf8",
      env: {
        E2E_REQUIRE_BUNDLES:
          STEP_ENV.exec(
            stepOf("static-checks", "Tests that read the build")
          )?.[1] ?? "",
        PATH: `${path.join(dir, "bin")}:${process.env.PATH}`,
      },
    });

  const BUNDLES = {
    admin: "apps/admin/dist/worker.js",
    catalog: "apps/catalog/dist/server/assets/index.js",
    web: "apps/web/dist/client/assets/index.js",
  };

  /** Writes the bundle files of the apps asked for, a file with no .js and a .js at any depth for each. */
  function build(apps) {
    for (const app of apps) {
      const file = path.join(dir, BUNDLES[app]);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, "");
    }
  }

  const called = () =>
    readFileSync(path.join(dir, "bun-called"), "utf8").trim();

  it("falha sem apps/admin/dist/*.js, antes de chamar o vitest", () => {
    build(["web", "catalog"]);
    mkdirSync(path.join(dir, "apps/admin/dist"), { recursive: true });
    writeFileSync(path.join(dir, "apps/admin/dist/README.md"), "");
    const result = step();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("did not produce the Admin bundle");
    expect(() => called()).toThrow();
  });

  it("falha sem .js em apps/web/dist, antes de chamar o vitest", () => {
    build(["admin", "catalog"]);
    mkdirSync(path.join(dir, "apps/web/dist/client"), { recursive: true });
    writeFileSync(path.join(dir, "apps/web/dist/client/index.html"), "");
    const result = step();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("apps/web/dist has no .js file");
    expect(() => called()).toThrow();
  });

  it("falha sem apps/web/dist", () => {
    build(["admin", "catalog"]);
    const result = step();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("apps/web/dist has no .js file");
    expect(() => called()).toThrow();
  });

  it("falha sem .js em apps/catalog/dist, antes de chamar o vitest", () => {
    build(["admin", "web"]);
    mkdirSync(path.join(dir, "apps/catalog/dist"), { recursive: true });
    writeFileSync(path.join(dir, "apps/catalog/dist/wrangler.json"), "");
    const result = step();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("apps/catalog/dist has no .js file");
    expect(() => called()).toThrow();
  });

  it("falha sem apps/catalog/dist", () => {
    build(["admin", "web"]);
    const result = step();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("apps/catalog/dist has no .js file");
    expect(() => called()).toThrow();
  });

  it("com os três pacotes, roda os três testes de confinamento com E2E_REQUIRE_BUNDLES=1", () => {
    build(["admin", "web", "catalog"]);
    expect(step().status).toBe(0);
    expect(called()).toBe(
      "1 run test --project node apps/admin/src/access-mock-confinement.test.ts apps/web/e2e-real/confinement.test.ts scripts/workerd-db-confinement.test.mjs"
    );
  });

  it("o comando do passo roda exatamente os arquivos de BUILT_TEST_FILES", () => {
    build(["admin", "web", "catalog"]);
    expect(step().status).toBe(0);
    expect(called().split(" ").slice(5)).toEqual(BUILT_TEST_FILES);
  });
});
