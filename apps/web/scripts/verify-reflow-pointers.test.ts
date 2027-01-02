import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KNOWN_COARSE_FINDINGS } from "../e2e/reflow-known";

/**
 * Every spec that sweeps a screen at 320 px with the browser font at 20 px (or reads it at 360 px with 16) declares its
 * cases with `reflowTest` (`e2e/reflow.ts`), which runs each one with a mouse and with a finger. A spec that opens the
 * sweep with a plain `test` measures only the mouse, and the cut that shows only with a finger goes to the phone.
 *
 * Which specs are reflow specs is read from the folder: a name with "reflow", or an import from `./reflow`. Each one has
 * a line in `SPECS` with the exact number of plain `test(` calls and of `coarse:` options it keeps, and why; a new spec,
 * a new plain `test(` or a new `coarse: false` fails here until the line says so. `reflow-rotas.e2e.ts` runs only with
 * a finger by design and is checked for that. No exclusion that is not in `SPECS` or `OTHER`.
 */
const E2E = fileURLToPath(new URL("../e2e/", import.meta.url));

interface SpecRule {
  /** Plain `test(` calls in the part of the file that sweeps (a case that is not a reflow measure). */
  bare: number;
  /** Titles of the plain `test(` calls before `from` that read like a reflow case (320 px, 20 px) and stay plain. */
  before?: readonly string[];
  /** `reflowTest(` calls that leave the finger case out with `coarse:`. */
  coarse: number;
  /** The first line of the part of the file that sweeps, when the spec is a big file that sweeps in one place. */
  from?: string;
  /** Why each plain `test(` and each `coarse:` stays. */
  why: string;
}

const SPECS: Readonly<Record<string, SpecRule>> = {
  "cliente-da-venda-busca.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "cliente-da-venda-novo.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "cliente-da-venda-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "cliente-parecido-botao.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "clientes-reflow.e2e.ts": {
    bare: 0,
    coarse: 2,
    why: "the window of 1280 px is not a phone",
  },
  "result-cost-parts-wrap.e2e.ts": {
    bare: 1,
    coarse: 0,
    why: "the plain case reads the places of the pieces on one row with the default font, at 360 and 1280 px, not a sweep",
  },
  "dashboard/reflow-320.e2e.ts": {
    bare: 0,
    before: ["a 320 px, o valor do cartão não quebra em duas linhas"],
    coarse: 0,
    from: 'test.describe("o passo a passo do Resultado a 320 px com a letra do navegador em 24, 20 e 16 px"',
    why: "one card read at the default font, not the sweep with the browser font at 24, 20 and 16 px",
  },
  "despesas-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "email-preference-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "estoque-esqueleto-altura.e2e.ts": {
    bare: 0,
    coarse: 2,
    why: "the window of 1280 px is not a phone",
  },
  "estoque-faixa-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "estoque-reflow.e2e.ts": {
    bare: 0,
    coarse: 9,
    why: 'the window of 1280 px is not a phone, the SKU box and the one-line "Custo desconhecido" are measured at 360 to 1280 px with the mouse of the desktop, and the alignment and the three columns of a row (the three blocks side by side, in the same band), the value of the line of 48 rem, the line on both sides and the stacking of a row narrower than that are measured with the mouse of the desktop',
  },
  "expense-rule-created-notice.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "expenses.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a 320 px com letra de 20 px"',
    why: "",
  },
  "historico-mais-itens.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "historico-reflow.e2e.ts": {
    bare: 0,
    coarse: 4,
    why: "the window of 1280 px is not a phone",
  },
  "goals.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("Meta a 320 px com a letra do navegador em 20 px"',
    why: "",
  },
  "home/meta-anel-largura.e2e.ts": {
    bare: 0,
    coarse: 1,
    why: "the window of 1280 px is not a phone",
  },
  "home/meta-carrossel.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("Meta em carrossel a 320 px com a letra do navegador em 20 px"',
    why: "",
  },
  "home/meta-ritmo.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("Meta a 320 px com a letra do navegador em 20 px"',
    why: "",
  },
  "home/numero-em-mono.e2e.ts": {
    bare: 4,
    coarse: 1,
    why: "the plain cases read the face of the figures at 360 and 1280 px, not a sweep of the width; the windows of 760 and 1280 px are not a phone",
  },
  "home/valores-e-ranking.e2e.ts": {
    bare: 2,
    before: [
      "R$ 1.234.567,89 em Vendas hoje a 320 px com a letra em 24 px: o corte medido é o da lista, nem mais nem menos",
    ],
    coarse: 4,
    from: 'test.describe("Mais vendidos do mês a 320 px com a letra do navegador em 20 px"',
    why: "the heights test opens its own browser contexts, which a finger case would not share; the windows of 1024 to 1361 px, and the one of 1280 px that measures the columns of a nine-digit value, are not a phone; the case of the nine-digit figure at 24 px is a measured report (a best effort, not a promise) of one cut, and the case that asserts that value is the one at 20 px",
  },
  "import-offline-reason-width.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a 320 px com letra de 20 px"',
    why: "",
  },
  "inline-confirm.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a confirmação da linha a 320 px com a letra do navegador em 20 px"',
    why: "no plain test and no coarse option: every case of the confirmation at 320 px runs with a mouse and with a finger",
  },
  "listas-quadro-selo.e2e.ts": {
    bare: 0,
    coarse: 2,
    why: "the window of 1280 px is not a phone",
  },
  "money-nowrap-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "parar-dicas-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "products-title-actions.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a 320 px com letra de 20 px"',
    why: "",
  },
  "produto-variantes-estoque-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "produtos-preco-na-lista.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a 320 px com letra de 20 px"',
    why: "",
  },
  "pendencias-reflow.e2e.ts": {
    bare: 0,
    coarse: 1,
    why: "the window of 1280 px is not a phone",
  },
  "sale-receipt-mono.e2e.ts": {
    bare: 7,
    coarse: 0,
    why: "the other cases measure the geometry of the receipt at 360 and 1280 px and the arrival of the mono face, not a reflow with the browser font",
  },
  "recibo-pagamento-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "row-initials-edge.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "row-initials-large-font.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "sale-item-reflow.e2e.ts": {
    bare: 1,
    coarse: 0,
    why: "the order of the DOM does not depend on the size of anything, so there is nothing for a finger to change",
  },
  "settings-groups.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: "for (const fontPixels of [20, 24]) {",
    why: "",
  },
  "shell-reflow.e2e.ts": {
    bare: 0,
    coarse: 2,
    why: "the window of 1280 px is not a phone; the font of 24 px is a best effort, not a promise",
  },
  "subscription-offer-groups.e2e.ts": {
    bare: 0,
    coarse: 0,
    from: 'test.describe("a 320 px com letra de 20 px"',
    why: "",
  },
  "subtitulos-no-i.e2e.ts": {
    bare: 0,
    coarse: 1,
    why: "the window of 1280 px is not a phone",
  },
  "stock-variant-line-dot.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "thumbnail-row-edges.e2e.ts": {
    bare: 0,
    coarse: 3,
    why: "the window of 1280 px is not a phone",
  },
  "venda-dividida-reflow.e2e.ts": { bare: 0, coarse: 0, why: "" },
  "venda-exemplo-sob-o-campo.e2e.ts": {
    bare: 0,
    coarse: 2,
    why: "the window of 1280 px is not a phone",
  },
};

/** Files that name "reflow" or import it and are not specs of a screen. */
const OTHER: Readonly<Record<string, string>> = {
  "reflow-helper.e2e.ts":
    "tests the sweep itself with planted defects; it plants one that cuts only with a finger",
  "reflow-rotas.e2e.ts":
    "runs only with a finger (the one run of the routes without a spec of their own)",
};

const REFLOW_IMPORT = /from "\.{1,2}\/reflow"/;

function reflowFiles() {
  return readdirSync(E2E, { encoding: "utf8", recursive: true })
    .map((name) => name.split(sep).join("/"))
    .filter((name) => name.endsWith(".e2e.ts"))
    .filter(
      (name) =>
        name.includes("reflow") ||
        REFLOW_IMPORT.test(readFileSync(join(E2E, name), "utf8"))
    )
    .sort();
}

const count = (source: string, pattern: RegExp) =>
  [...source.matchAll(pattern)].length;

const BARE_TEST = /^\s*test(?:\.only)?\(/gm;
const REFLOW_TEST = /^\s*reflowTest\(/gm;
const COARSE_OPTION = /\bcoarse:/g;
const PLAIN_TEST_TITLE =
  /^\s*test(?:\.(?:only|skip|fixme|fail))?\(\s*(["'`])(.*?)\1/gms;
const REFLOW_TITLE = /\b320\s*px|\b20\s*px|reflow/i;

/** Titles of the plain `test(` calls in `source` that read like a reflow case. */
function reflowLookingTitles(source: string) {
  return [...source.matchAll(PLAIN_TEST_TITLE)]
    .map((match) => match[2] ?? "")
    .filter((title) => REFLOW_TITLE.test(title));
}

/** What is wrong with one spec, in words that name the fix. */
function problemsOf(name: string, whole: string, rule: SpecRule) {
  const start = rule.from === undefined ? 0 : whole.indexOf(rule.from);
  if (start < 0) {
    return [
      `${name}: the line that opens the sweep ("${rule.from}") is not in the file; update SPECS`,
    ];
  }
  const source = whole.slice(start);
  const found: string[] = [];
  const before = reflowLookingTitles(whole.slice(0, start));
  const allowed = [...(rule.before ?? [])];
  const unlisted = [...before];
  for (const title of allowed) {
    const at = unlisted.indexOf(title);
    if (at < 0) {
      found.push(
        `${name}: SPECS \`before\` lists "${title}", which is no longer a plain test before the sweep; remove it from the list`
      );
    } else {
      unlisted.splice(at, 1);
    }
  }
  for (const title of unlisted) {
    found.push(
      `${name}: plain \`test("${title}")\` before the part that sweeps reads like a reflow case; declare it with reflowTest, or list it in SPECS \`before\` with the reason`
    );
  }
  if (count(source, REFLOW_TEST) === 0) {
    found.push(
      `${name}: no \`reflowTest(\`: its cases measure only the mouse; declare them with reflowTest`
    );
  }
  const bare = count(source, BARE_TEST);
  if (bare !== rule.bare) {
    found.push(
      `${name}: ${bare} plain \`test(\` where SPECS allows ${rule.bare}; declare the case with reflowTest, or say in SPECS why it stays`
    );
  }
  const coarse = count(source, COARSE_OPTION);
  if (coarse !== rule.coarse) {
    found.push(
      `${name}: ${coarse} \`coarse:\` where SPECS allows ${rule.coarse}; a case without the finger needs its reason in SPECS`
    );
  }
  return found;
}

const RULE: SpecRule = { bare: 0, coarse: 0, why: "" };

describe("the reflow specs run with a finger too", () => {
  it("every reflow spec is in SPECS or in OTHER, and none of them is gone", () => {
    expect(reflowFiles()).toEqual(
      [...Object.keys(SPECS), ...Object.keys(OTHER)].sort()
    );
  });

  it("each spec declares its cases with reflowTest and keeps only the plain tests and coarse options SPECS names", () => {
    const problems = Object.entries(SPECS).flatMap(([name, rule]) =>
      problemsOf(name, readFileSync(join(E2E, name), "utf8"), rule)
    );
    expect(problems).toEqual([]);
  });

  it("the other specs of a folder of e2e/ keep no plain test that reads like a reflow case", () => {
    const named = new Set([...Object.keys(SPECS), ...Object.keys(OTHER)]);
    const inFolders = readdirSync(E2E, { encoding: "utf8", recursive: true })
      .map((name) => name.split(sep).join("/"))
      .filter((name) => name.includes("/") && name.endsWith(".e2e.ts"))
      .filter((name) => !named.has(name));
    expect(inFolders.length).toBeGreaterThan(0);
    const found = inFolders.flatMap((name) =>
      reflowLookingTitles(readFileSync(join(E2E, name), "utf8")).map(
        (title) => `${name}: "${title}"`
      )
    );
    expect(
      found,
      "a plain test that reads like a reflow case: declare it with reflowTest in a reflow spec"
    ).toEqual([]);
  });

  it("each exception in SPECS has its reason", () => {
    const missing = Object.entries(SPECS)
      .filter(
        ([, rule]) => rule.bare + rule.coarse + (rule.before?.length ?? 0) > 0
      )
      .filter(([, rule]) => rule.why.trim().length < 20)
      .map(([name]) => name);
    expect(missing).toEqual([]);
  });

  it("the routes spec and the helper spec keep what makes them what they are", () => {
    const rotas = readFileSync(join(E2E, "reflow-rotas.e2e.ts"), "utf8");
    expect(rotas).toContain("test.use({ hasTouch: true, isMobile: true });");
    expect(rotas).toContain("fontPixels: BEST_EFFORT_FONT_PIXELS");
    expect(rotas).toContain("Object.entries(COVERED_24)");
    expect(rotas).toContain("const KNOWN_FINDINGS_24");
    const helper = readFileSync(join(E2E, "reflow-helper.e2e.ts"), "utf8");
    expect(count(helper, REFLOW_TEST)).toBe(3);
    expect(helper).toContain("@media (pointer: coarse)");
  });

  it("the list of known findings has every field and no repeated line", () => {
    const lines = KNOWN_COARSE_FINDINGS;
    const keys = lines.map(
      (line) =>
        `${line.spec}|${line.selector}|${line.clientWidth}|${line.scrollWidth}`
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const line of lines) {
      expect(Object.keys(SPECS)).toContain(line.spec);
      expect(line.cases.length).toBeGreaterThan(0);
      expect(line.screen.trim().length).toBeGreaterThan(0);
      expect(line.selector.trim().length).toBeGreaterThan(0);
      expect(line.reason.trim().length).toBeGreaterThanOrEqual(30);
      expect(line.scrollWidth).toBeGreaterThan(line.clientWidth);
      expect(Number.isInteger(line.clientWidth)).toBe(true);
      expect(Number.isInteger(line.scrollWidth)).toBe(true);
    }
  });
});

describe("the check fails on what it says it fails on", () => {
  const WITH = 'reflowTest("a 320 px", async ({ page }) => {});\n';

  it("passes a spec that declares its case with reflowTest", () => {
    expect(problemsOf("a.e2e.ts", WITH, RULE)).toEqual([]);
  });

  it("fails a spec with no reflowTest", () => {
    const found = problemsOf(
      "a.e2e.ts",
      'test("a 320 px", async ({ page }) => {});\n',
      { ...RULE, bare: 1 }
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("no `reflowTest(`");
  });

  it("fails a plain test added next to a reflowTest, indented or with .only", () => {
    for (const added of [
      'test("novo", async () => {});\n',
      '  test("novo", async () => {});\n',
      'test.only("novo", async () => {});\n',
    ]) {
      const found = problemsOf("a.e2e.ts", WITH + added, RULE);
      expect(found).toHaveLength(1);
      expect(found[0]).toContain("1 plain `test(` where SPECS allows 0");
    }
  });

  it("does not count test.describe, test.use or test.skip as a case", () => {
    const source = `${WITH}test.describe("g", () => {});\ntest.use({});\ntest.skip(() => true, "x");\n`;
    expect(problemsOf("a.e2e.ts", source, RULE)).toEqual([]);
  });

  it("fails a case that leaves the finger out without a line that says so", () => {
    const source = `${WITH}reflowTest("b", async () => {}, { coarse: false });\n`;
    const found = problemsOf("a.e2e.ts", source, RULE);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("1 `coarse:` where SPECS allows 0");
    expect(problemsOf("a.e2e.ts", source, { ...RULE, coarse: 1 })).toEqual([]);
  });

  it("reads only the part of a big file that sweeps, and fails when its opening line is gone", () => {
    const big = `test("outro", async () => {});\nSWEEP\n${WITH}`;
    expect(problemsOf("a.e2e.ts", big, { ...RULE, from: "SWEEP" })).toEqual([]);
    const found = problemsOf("a.e2e.ts", big, { ...RULE, from: "NAO EXISTE" });
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("is not in the file");
  });
  it("fails a reflow-looking plain test written before the part that sweeps, and lets a listed one stay", () => {
    const opening = 'test.describe("SWEEP", () => {});\n';
    const rule = { ...RULE, from: "SWEEP" };
    for (const early of [
      'test("a 320 px, o gráfico lê", async () => {});\n',
      '  test.only("com a letra em 20 px", async () => {});\n',
      'test(\n  "reflow do menu",\n  async () => {}\n);\n',
      'test.skip("a 320 px, o gráfico lê", async () => {});\n',
    ]) {
      const found = problemsOf("a.e2e.ts", early + opening + WITH, rule);
      expect(found).toHaveLength(1);
      expect(found[0]).toContain("before the part that sweeps");
    }
    const listed = 'test("a 320 px, o gráfico lê", async () => {});\n';
    expect(
      problemsOf("a.e2e.ts", listed + opening + WITH, {
        ...rule,
        before: ["a 320 px, o gráfico lê"],
      })
    ).toEqual([]);
    const twice = problemsOf("a.e2e.ts", listed + listed + opening + WITH, {
      ...rule,
      before: ["a 320 px, o gráfico lê"],
    });
    expect(twice).toHaveLength(1);
    expect(twice[0]).toContain("before the part that sweeps");
    const stale = problemsOf("a.e2e.ts", opening + WITH, {
      ...rule,
      before: ["a 320 px, o gráfico lê"],
    });
    expect(stale).toHaveLength(1);
    expect(stale[0]).toContain("no longer a plain test before the sweep");
  });

  it("does not take a plain test with no reflow title before the sweep for a reflow case", () => {
    const early = 'test("mostra o total", async () => {});\n';
    expect(
      problemsOf("a.e2e.ts", `${early}SWEEP\n${WITH}`, {
        ...RULE,
        from: "SWEEP",
      })
    ).toEqual([]);
  });
});
