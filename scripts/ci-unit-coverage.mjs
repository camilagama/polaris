import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The guard of the split of the unit tests: every test file `vitest list --filesOnly` finds runs in exactly one of the
 * shards. Compares that list (written by the static-checks job, which does not shard: `list` ignores `--shard`) with
 * the union of the JSON reports of the shards (`unit-tests-report-shard-<n>/report.json`). A missing, unreadable or
 * empty report, a file no shard ran, a file run more often than the list has it, a file outside the repository, and a
 * list or union without the `admin-workerd` file each fail it with a line that names the cause; the exit code is then 1.
 *
 * The `admin-workerd` file is checked by name because a Workers project that matches no file passes in silence
 * (vitest.config.ts): without it in the list, the comparison would agree on a list that already lost it.
 *
 * Usage:
 *   node scripts/ci-unit-coverage.mjs --list unit-tests-list/list.json --reports unit-tests-reports --shards 4
 *     [--root <repository root; defaults to the current folder>]
 */

export const WORKERD_FILE = "apps/admin/src/worker.workerd.test.ts";

const SKIPPED = new Set(["pending", "skipped", "todo"]);
const SHARD_FOLDER = /^unit-tests-report-shard-(\d+)$/;

export const reportPath = (reports, shard) =>
  join(reports, `unit-tests-report-shard-${shard}`, "report.json");

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

const sum = (values) => values.reduce((total, n) => total + n, 0);

function relativeTo(root, file, problems, source) {
  const absolute = resolve(root, file);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (!absolute.startsWith(prefix)) {
    problems.push(`${source}: ${file} está fora da raiz ${root}`);
    return null;
  }
  return absolute.slice(prefix.length).split(sep).join("/");
}

function readJsonOrProblem(path, problems, what) {
  if (!existsSync(path)) {
    problems.push(`${what} ausente: ${path}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    problems.push(`${what} ilegível: ${path} (${error.message})`);
    return null;
  }
}

/** How many times each file is in the list, by its path from the root. */
function listedFiles(list, root, problems) {
  const expected = new Map();
  if (!Array.isArray(list) || list.length === 0) {
    problems.push("a lista completa está vazia ou não é uma lista");
    return expected;
  }
  for (const entry of list) {
    const file = relativeTo(root, entry?.file ?? "", problems, "lista");
    if (file !== null) {
      increment(expected, file);
    }
  }
  return expected;
}

/**
 * One shard's report: its files go into `ran` and `whereRan`, the files with a passed test into `passed`, its skipped
 * tests into `skipped`.
 */
function readShard({
  shard,
  report,
  root,
  problems,
  ran,
  whereRan,
  passed,
  skipped,
}) {
  const results = Array.isArray(report.testResults) ? report.testResults : [];
  if (results.length === 0) {
    problems.push(`relatório do shard ${shard} vazio: nenhum arquivo de teste`);
    return null;
  }
  for (const result of results) {
    const file = relativeTo(
      root,
      result?.name ?? "",
      problems,
      `shard ${shard}`
    );
    if (file === null) {
      continue;
    }
    increment(ran, file);
    whereRan.set(file, [...(whereRan.get(file) ?? []), shard]);
    for (const test of result.assertionResults ?? []) {
      if (test.status === "passed") {
        passed.add(file);
      }
      if (SKIPPED.has(test.status)) {
        skipped.push(`${file} > ${test.fullName ?? test.title}`);
      }
    }
  }
  return {
    files: results.length,
    shard,
    skipped: (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0),
    tests: report.numTotalTests ?? 0,
  };
}

function shardsRan({ reports, shards, root, problems }) {
  const ran = new Map();
  const whereRan = new Map();
  const passed = new Set();
  const perShard = [];
  const skipped = [];
  for (const shard of reports.keys()) {
    if (!(Number.isInteger(shard) && shard >= 1 && shard <= shards)) {
      problems.push(`relatório de um shard fora de 1..${shards}: ${shard}`);
    }
  }
  for (let shard = 1; shard <= shards; shard += 1) {
    const report = reports.get(shard);
    if (report === undefined) {
      problems.push(`relatório do shard ${shard} ausente`);
    } else if (report !== null) {
      const summary = readShard({
        passed,
        problems,
        ran,
        report,
        root,
        shard,
        skipped,
        whereRan,
      });
      if (summary) {
        perShard.push(summary);
      }
    }
  }
  return { passed, perShard, ran, skipped: skipped.sort(), whereRan };
}

/** Files the list has more often than the shards ran them, and files the shards ran more often than the list has. */
function differences(expected, ran, whereRan, problems) {
  const missing = [];
  const repeated = [];
  for (const [file, times] of expected) {
    if ((ran.get(file) ?? 0) < times) {
      missing.push(file);
    }
  }
  for (const [file, times] of ran) {
    const want = expected.get(file) ?? 0;
    const shards = whereRan.get(file).join(", ");
    if (want === 0) {
      problems.push(
        `arquivo rodado que a lista não tem: ${file} (shard ${shards})`
      );
    } else if (times > want) {
      repeated.push(file);
      problems.push(`arquivo repetido: ${file} (shards ${shards})`);
    }
  }
  for (const file of missing.sort()) {
    problems.push(`arquivo da lista que nenhum shard rodou: ${file}`);
  }
  return { missing, repeated };
}

/**
 * Compares the list with the shard reports. `list` is the parsed `vitest list --filesOnly --json` (an array of
 * `{ file, projectName }`); `reports` maps each shard number (1..shards) to its parsed report, or to null when it could
 * not be read (the reason is already in `problems`).
 */
export function compare({ list, reports, shards, root, problems = [] }) {
  const expected = listedFiles(list, root, problems);
  const { passed, perShard, ran, skipped, whereRan } = shardsRan({
    problems,
    reports,
    root,
    shards,
  });
  const { missing, repeated } = differences(expected, ran, whereRan, problems);
  if (!expected.has(WORKERD_FILE)) {
    problems.push(`a lista não tem ${WORKERD_FILE} (projeto admin-workerd)`);
  }
  if (!ran.has(WORKERD_FILE)) {
    problems.push(`nenhum shard rodou ${WORKERD_FILE} (projeto admin-workerd)`);
  } else if (!passed.has(WORKERD_FILE)) {
    problems.push(
      `nenhum teste de ${WORKERD_FILE} passou (projeto admin-workerd)`
    );
  }
  return {
    missing,
    perShard,
    problems,
    repeated,
    skipped,
    total: sum([...expected.values()]),
    union: sum([...ran.values()]),
    workerdRan: passed.has(WORKERD_FILE),
  };
}

/**
 * Every `unit-tests-report-shard-<n>/report.json` of the folder, by `n`: a shard beyond the expected count (a matrix
 * that no longer matches `--shards`) is read too, so the comparison names it.
 */
function readReports(folder, problems) {
  const reports = new Map();
  if (!existsSync(folder)) {
    return reports;
  }
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const match = SHARD_FOLDER.exec(entry.name);
    if (!(entry.isDirectory() && match)) {
      continue;
    }
    const shard = Number(match[1]);
    const path = reportPath(folder, shard);
    if (existsSync(path)) {
      reports.set(
        shard,
        readJsonOrProblem(path, problems, `relatório do shard ${shard}`)
      );
    }
  }
  return reports;
}

function argsOf(argv) {
  const args = { root: process.cwd() };
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (
      !(
        ["--list", "--reports", "--shards", "--root"].includes(name) &&
        value !== undefined
      )
    ) {
      throw new Error(`argumento inválido: ${name}`);
    }
    args[name.slice(2)] = value;
  }
  const shards = Number(args.shards);
  if (!(args.list && args.reports && Number.isInteger(shards) && shards >= 1)) {
    throw new Error(
      "uso: --list <list.json> --reports <pasta> --shards <n> [--root <raiz>]"
    );
  }
  return { ...args, root: resolve(args.root), shards };
}

function printResult(result, shards, log) {
  for (const shard of result.perShard) {
    log(
      `shard ${shard.shard}/${shards}: ${shard.files} arquivos, ${shard.tests} testes, ${shard.skipped} pulados`
    );
  }
  const tests = sum(result.perShard.map((shard) => shard.tests));
  log(
    `total da lista ${result.total}, união dos shards ${result.union}, faltando ${result.missing.length}, repetidos ${result.repeated.length}, testes ${tests}, ${WORKERD_FILE} ${result.workerdRan ? "presente" : "ausente"}`
  );
  if (result.skipped.length > 0) {
    log(`pulados (${result.skipped.length}):`);
    for (const line of result.skipped) {
      log(`  ${line}`);
    }
  }
  for (const problem of result.problems) {
    log(`::error::${problem}`);
  }
}

export function main(argv, log = console.log) {
  let args;
  try {
    args = argsOf(argv);
  } catch (error) {
    log(`::error::${error.message}`);
    return 1;
  }
  const problems = [];
  const list = readJsonOrProblem(args.list, problems, "lista completa");
  const reports = readReports(args.reports, problems);
  const result = compare({
    list: list ?? [],
    problems,
    reports,
    root: args.root,
    shards: args.shards,
  });
  printResult(result, args.shards, log);
  return result.problems.length > 0 ? 1 : 0;
}

const JOB_START = /^ {2}[^\s#]/;
const STEP_START = /^ {6}- /;
const LEADING_SPACES = /^ */;
const MATRIX_LINE = /^ {8}shard: \[(.*)\]$/m;
const NAME_LINE = /^ {4}name: (.*)$/m;
const STEP_NAME = /^ {6}(?:- | {2})name: (.*)$/m;
const STEP_IF = /^ {6}(?:- | {2})if: (.*)$/m;
const RUN_LINE = /^ {6}(?:- | {2})run: (.*)$/m;
const WHITESPACE = /\s+/;
const CONTINUATION = /\\\n\s*/g;
const VITEST_LINE = /^bun run test(\s|$)/;
const SHARD_OF_NAME = /^Unit tests \(shard (.+)\/(\d+)\)$/;
const SHARD_OF_COMMAND = /--shard=(.+?)\/(\d+)(?:\s|$)/;
const SHARDS_OF_GUARD = /--shards (\d+)(?:\s|$)/;

/** A workflow expression, written without a template placeholder in a plain string. */
const expression = (inner) => ["$", "{{ ", inner, " }}"].join("");

export const STEP_CONDITION = expression(
  "!cancelled() && steps.install.outcome == 'success'"
);
const MATRIX_SHARD = expression("matrix.shard");

export const CHECKS_NAME = "Checks (lint, types, knip, build, tests)";
const BUILT_STEP = "Tests that read the build";

/**
 * The test files that skip or read an empty list without the build, and so run in the static-checks step after it. A file
 * that leaves the command of that step runs nowhere with a build: the shards have none.
 */
export const BUILT_TEST_FILES = [
  "apps/admin/src/access-mock-confinement.test.ts",
  "apps/web/e2e-real/confinement.test.ts",
  "scripts/workerd-db-confinement.test.mjs",
];
const LIST_STEP = "List every unit test file";

/** The steps static-checks must keep, in this order, each with this command and the install condition. */
export const STATIC_STEPS = [
  ["Lint", "bun run lint"],
  ["Format", "bun run format:check"],
  ["Import boundaries", "bun run boundaries"],
  [
    "Schema drift",
    [
      "bun run --filter @polaris/db db:generate",
      'if [ -n "$(git status --porcelain -- packages/db/drizzle)" ]; then',
      "  git status --porcelain -- packages/db/drizzle",
      '  echo "::error::drizzle-kit generate produced changes; commit the generated migration.";',
      "  exit 1",
      "fi",
    ].join("\n"),
  ],
  ["Typecheck", "bun run typecheck"],
  ["Knip", "bun run knip"],
  ["Build", "bun run build"],
  ["No offline lab in the production build", "bun run verify:no-lab-in-build"],
];

const unitTestsCommand = (count) =>
  `bun run test --shard=${MATRIX_SHARD}/${count} --reporter=default --reporter=github-actions --reporter=json --outputFile.json=unit-tests-report/report.json`;

const indentOf = (line) => LEADING_SPACES.exec(line)[0].length;

/** The text of a job of the workflow: from `  <name>:` to the next job (a line indented by two spaces). */
export function jobBlock(workflow, name) {
  const lines = workflow.split("\n");
  const start = lines.indexOf(`  ${name}:`);
  if (start === -1) {
    return null;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => JOB_START.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

/** The steps of a job, each as its text from `      - ` to the next step. */
function stepsOf(block) {
  const steps = [];
  for (const line of block.split("\n")) {
    if (STEP_START.test(line)) {
      steps.push([line]);
    } else if (steps.length > 0) {
      steps.at(-1).push(line);
    }
  }
  return steps.map((lines) => lines.join("\n"));
}

/** The `run` of a step: the one-line command, or the `run: |` body without its indentation. */
export function runOf(step) {
  const match = RUN_LINE.exec(step);
  if (!match) {
    return null;
  }
  if (match[1] !== "|") {
    return match[1];
  }
  const lines = step
    .slice(match.index + match[0].length)
    .split("\n")
    .slice(1);
  const indent = indentOf(lines.find((line) => line.trim() !== "") ?? "");
  const body = [];
  for (const line of lines) {
    if (line.trim() !== "" && indentOf(line) < indent) {
      break;
    }
    body.push(line.slice(indent));
  }
  return body.join("\n").trimEnd();
}

const stepNamed = (block, name) =>
  stepsOf(block).find((step) => STEP_NAME.exec(step)?.[1] === name) ?? null;

function shardCountProblems(unit, checks) {
  const problems = [];
  const matrix = MATRIX_LINE.exec(unit)?.[1]
    .split(",")
    .map((value) => value.trim());
  const count = matrix?.length ?? 0;
  if (
    !matrix ||
    count === 0 ||
    matrix.some((value, i) => value !== String(i + 1))
  ) {
    problems.push(
      `a matriz do unit-tests não é exatamente 1..n: [${matrix ?? ""}]`
    );
  }
  const name = SHARD_OF_NAME.exec(NAME_LINE.exec(unit)?.[1] ?? "");
  if (!(name && name[1] === MATRIX_SHARD && Number(name[2]) === count)) {
    problems.push(
      `o nome do unit-tests não é "Unit tests (shard ${MATRIX_SHARD}/${count})"`
    );
  }
  const command = runOf(stepNamed(unit, "Unit tests") ?? "") ?? "";
  const shard = SHARD_OF_COMMAND.exec(command);
  if (!(shard && shard[1] === MATRIX_SHARD && Number(shard[2]) === count)) {
    problems.push(`o comando do unit-tests não corta em ${count} partes`);
  }
  if (command !== unitTestsCommand(count)) {
    problems.push(
      `o comando do unit-tests mudou (filtro, relator ou saída): ${command}`
    );
  }
  const guard = SHARDS_OF_GUARD.exec(checks)?.[1];
  if (Number(guard) !== count) {
    problems.push(
      `a guarda do agregador lê ${guard ?? "nenhum"} shards, a matriz tem ${count}`
    );
  }
  return problems;
}

/** The `run` of the step as one line per command: a command split with a trailing backslash is joined. */
const commandLines = (command) =>
  command
    .replace(CONTINUATION, " ")
    .split("\n")
    .map((line) => line.trim());

const checksBundle = (line, app) =>
  line.startsWith("if ") &&
  (line.includes(`compgen -G "apps/${app}/dist/`) ||
    line.includes(`find apps/${app}/dist `));

function builtStepProblems(step) {
  const problems = [];
  if (!step.includes('E2E_REQUIRE_BUNDLES: "1"')) {
    problems.push("os testes que leem o build rodam sem E2E_REQUIRE_BUNDLES=1");
  }
  const lines = commandLines(runOf(step) ?? "");
  const vitestAt = lines.findIndex((line) => VITEST_LINE.test(line));
  const named = vitestAt === -1 ? [] : lines[vitestAt].split(WHITESPACE);
  for (const file of BUILT_TEST_FILES) {
    if (!named.includes(file)) {
      problems.push(`os testes que leem o build não rodam ${file}`);
    }
  }
  for (const app of ["admin", "web", "catalog"]) {
    const before = vitestAt === -1 ? lines : lines.slice(0, vitestAt);
    if (!before.some((line) => checksBundle(line, app))) {
      problems.push(
        `os testes que leem o build não conferem o pacote de apps/${app}/dist antes do vitest`
      );
    }
  }
  return problems;
}

function staticProblems(staticChecks) {
  const problems = [];
  let previous = -1;
  const steps = stepsOf(staticChecks);
  for (const [name, command] of STATIC_STEPS) {
    const at = steps.findIndex((step) => STEP_NAME.exec(step)?.[1] === name);
    if (at === -1) {
      problems.push(`o static-checks não tem o passo ${name}`);
      continue;
    }
    if (at < previous) {
      problems.push(`o passo ${name} saiu da ordem`);
    }
    previous = at;
    if (STEP_IF.exec(steps[at])?.[1] !== STEP_CONDITION) {
      problems.push(`o passo ${name} mudou de condição`);
    }
    if (runOf(steps[at]) !== command) {
      problems.push(`o passo ${name} mudou de comando`);
    }
  }
  const indexOf = (name) =>
    steps.findIndex((step) => STEP_NAME.exec(step)?.[1] === name);
  const build = indexOf("Build");
  const built = indexOf(BUILT_STEP);
  const listed = indexOf(LIST_STEP);
  if (built === -1 || built < build) {
    problems.push(
      "o static-checks não roda os testes que leem o build depois do Build"
    );
  } else {
    problems.push(...builtStepProblems(steps[built]));
  }
  if (listed === -1) {
    problems.push("o static-checks não grava a lista completa dos testes");
  }
  for (const at of [built, listed]) {
    if (at !== -1 && STEP_IF.exec(steps[at])?.[1] !== STEP_CONDITION) {
      problems.push(
        `o passo ${STEP_NAME.exec(steps[at])[1]} mudou de condição`
      );
    }
  }
  return problems;
}

function aggregateProblems(checks) {
  const problems = [];
  if (NAME_LINE.exec(checks)?.[1] !== CHECKS_NAME) {
    problems.push(`o agregador não se chama ${CHECKS_NAME}`);
  }
  if (!checks.includes("\n    needs: [static-checks, unit-tests]\n")) {
    problems.push("o agregador não depende de static-checks e unit-tests");
  }
  if (!checks.includes(`\n    if: ${expression("always()")}\n`)) {
    problems.push(
      "o agregador não roda com always(): um needs vermelho o deixaria pulado"
    );
  }
  return problems;
}

/**
 * What must hold in ci.yml for the split to lose nothing: the three jobs exist, the shard count is the same in the
 * matrix (exactly 1..n), the job name, the vitest command and the guard, the command has no filter, static-checks keeps
 * every check of the old job with its command, condition and order, and the aggregate keeps the required name, waits
 * for both parts and runs with always(). No job of the split has continue-on-error.
 */
export function workflowProblems(workflow) {
  const staticChecks = jobBlock(workflow, "static-checks");
  const unit = jobBlock(workflow, "unit-tests");
  const checks = jobBlock(workflow, "checks");
  const absent = [
    ["static-checks", staticChecks],
    ["unit-tests", unit],
    ["checks", checks],
  ]
    .filter(([, block]) => block === null)
    .map(([name]) => `o ci.yml não tem o job ${name}`);
  if (absent.length > 0) {
    return absent;
  }
  const problems = [
    ...shardCountProblems(unit, checks),
    ...staticProblems(staticChecks),
    ...aggregateProblems(checks),
  ];
  for (const [name, block] of [
    ["static-checks", staticChecks],
    ["unit-tests", unit],
    ["checks", checks],
  ]) {
    if (block.includes("continue-on-error")) {
      problems.push(`o job ${name} tem continue-on-error`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
