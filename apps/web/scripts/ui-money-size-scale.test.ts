import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md "Dinheiro é o componente `Money`", regra 3: todo valor em reais usa um dos quatro `text-value-*` (`sm`,
 * `md`, `lg`, `xl`), ou o tamanho da frase em que está (`text-xs`, `text-sm`, `text-support`, `text-section`). Os
 * tamanhos de corpo do Tailwind (`text-base`, `text-lg` … `text-9xl`) não são da escala e dão um quarto tamanho ao
 * lado do `text-value-md` das listas. A varredura lê todo `.tsx` de produção de `src/` fora de `ui/`, acha cada
 * `<Money` e `<MoneyText` e lê o tamanho que o valor herda: o do próprio elemento e, se ele não escreve um, o do
 * ancestral mais próximo que escreve (o tamanho de texto é herdado). Um `size` na peça decide por ela e dispensa a
 * leitura dos ancestrais. `PENDENTES` é a lista exata dos arquivos que ainda têm o desvio; só encolhe.
 *
 * Limite: o tamanho posto por uma variável ou por um componente de fora do arquivo não é resolvido; só a classe
 * escrita na tag do elemento (também dentro de `cn(...)` ou de uma condição) é lida.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDENTES: readonly string[] = [];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const OUT_OF_SCOPE = /^src\/(?:ui|ui-gallery|offline-poc|server)\//;

const TAG = /(?:(?<![\w$.)\]])|(?=<\/))<(\/?)([A-Za-z][\w.]*)?(?=[\s/>])/g;
const MONEY_TAG = /^Money(?:Text)?$/;
const OWN_SIZE = /\ssize=/;

const OFF_SCALE = "(?:base|lg|xl|[2-9]xl)";
const ON_SCALE = "(?:xs|sm|support|section|value-(?:sm|md|lg|xl))";
const CLASS_START = String.raw`(?<![\w:./[\]-])(?:[\w[\]-]+:)*`;
const CLASS_END = String.raw`(?:\/[\w.[\]-]+)?(?![\w-])`;
const OFF_SCALE_CLASS = new RegExp(
  `${CLASS_START}text-${OFF_SCALE}${CLASS_END}`,
  "g"
);
const ANY_SIZE_CLASS = new RegExp(
  `${CLASS_START}text-(?:${OFF_SCALE}|${ON_SCALE}|\\[[^\\]]+\\])${CLASS_END}`
);

/** Comments become spaces (newlines stay), so a commented class or tag is not read. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

interface Open {
  end: number;
  name: string;
  selfClosing: boolean;
  tag: string;
}

const offScaleClasses = (tag: string) => [
  ...new Set(tag.match(OFF_SCALE_CLASS) ?? []),
];

/** The off-scale size classes that the amount at `tag` inherits: its own, or those of the nearest ancestor that sets a size. */
function inheritedOffScale(tag: string, ancestors: readonly Open[]): string[] {
  if (OWN_SIZE.test(tag)) {
    return [];
  }
  const own = offScaleClasses(tag);
  if (own.length > 0 || ANY_SIZE_CLASS.test(tag)) {
    return own;
  }
  for (let index = ancestors.length - 1; index >= 0; index -= 1) {
    const ancestorTag = ancestors[index]?.tag ?? "";
    if (ANY_SIZE_CLASS.test(ancestorTag)) {
      return offScaleClasses(ancestorTag);
    }
  }
  return [];
}

export function moneySizeFaults(rawSource: string): string[] {
  const source = blankComments(rawSource);
  const stack: Open[] = [];
  const faults: string[] = [];
  for (const match of source.matchAll(TAG)) {
    const at = match.index;
    while (stack.length > 0) {
      const top = stack.at(-1);
      if (top?.selfClosing && top.end < at) {
        stack.pop();
      } else {
        break;
      }
    }
    const name = match[2] ?? "";
    if (match[1] === "/") {
      let found = stack.length - 1;
      while (found >= 0 && stack[found]?.name !== name) {
        found -= 1;
      }
      if (found >= 0) {
        stack.length = found;
      }
      continue;
    }
    const end = jsxTagEnd(source, at + match[0].length);
    const tag = source.slice(at, end + 1);
    if (MONEY_TAG.test(name)) {
      const classes = inheritedOffScale(tag, stack);
      if (classes.length > 0) {
        faults.push(`<${name}> em ${classes.join(", ")}`);
      }
    }
    stack.push({ end, name, selfClosing: source[end - 1] === "/", tag });
  }
  return faults;
}

interface Entry {
  file: string;
  text: string;
}

export function moneySizeProblems(
  pending: readonly string[],
  entries: readonly Entry[]
): string[] {
  const problems: string[] = [];
  const listed = new Set(pending);
  const seen = new Set<string>();
  for (const { file, text } of entries) {
    if (OUT_OF_SCOPE.test(file)) {
      continue;
    }
    const faults = moneySizeFaults(text);
    if (faults.length > 0) {
      seen.add(file);
      if (!listed.has(file)) {
        problems.push(
          `${file}: valor em reais fora da escala (${[...new Set(faults)].join("; ")}); use um \`text-value-sm|md|lg|xl\` (ou \`size\` na peça) ou o tamanho da frase (\`text-sm\`, \`text-support\`, \`text-xs\`, \`text-section\`)`
        );
      }
    }
  }
  for (const file of pending) {
    if (!seen.has(file)) {
      problems.push(`${file}: está em PENDENTES e não tem mais o desvio`);
    }
  }
  if (
    !pending.every(
      (file, index) => index === 0 || (pending[index - 1] ?? "") < file
    )
  ) {
    problems.push("PENDENTES fora de ordem ou com repetição");
  }
  return problems;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return TSX.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources: Entry[] = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

describe("tamanho do valor em reais (text-value-*)", () => {
  it("fora de ui/ nenhum valor em reais herda text-base, text-lg ou maior", () => {
    expect(moneySizeProblems(PENDENTES, sources)).toEqual([]);
  });

  it("a varredura lê o gráfico do Início, o do Resultado e a meta", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/home/home-chart.tsx")).toBe(true);
    expect(files.has("src/dashboard/result-chart.tsx")).toBe(true);
    expect(files.has("src/home/home-goal.tsx")).toBe(true);
    expect(files.has("src/ui/money.tsx")).toBe(true);
  });
});

describe("controle plantado do tamanho do valor", () => {
  const entry = (text: string, file = "src/a.tsx"): Entry[] => [{ file, text }];

  it("reprova o trecho antigo de home-chart e nomeia o arquivo", () => {
    const old = `<p className="grid gap-0.5">
        <span className="font-semibold text-lg">
          <MoneyText text={formatBrlAmount(total)} />
        </span>
        <span className="text-muted-foreground text-support">{where}</span>
      </p>`;
    const problems = moneySizeProblems(
      [],
      entry(old, "src/home/home-chart.tsx")
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/home/home-chart.tsx");
    expect(problems[0]).toContain("text-lg");
  });

  it("reprova o trecho antigo da meta, com Figure entre o parágrafo e o valor", () => {
    const old = `<p className="font-semibold text-lg leading-7 tracking-tight">
      <Figure>
        <MoneyText text={formatGoalValue(goal.kind, progress.value)} />
      </Figure>
    </p>`;
    expect(moneySizeProblems([], entry(old))).toHaveLength(1);
  });

  it.each([
    "text-base",
    "text-lg",
    "text-xl",
    "text-2xl",
    "text-3xl",
    "text-4xl",
    "md:text-lg",
    "text-lg/7",
  ])("reprova %s no elemento que contém o valor", (cls) => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<dd className="font-semibold ${cls}"><MoneyText text="x" /></dd>`
        )
      )
    ).toHaveLength(1);
  });

  it("reprova o tamanho escrito dentro de cn(...) e o escrito na própria peça", () => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<dd className={cn("font-semibold", big && "text-xl")}><Money amount="1" /></dd>`
        )
      )
    ).toHaveLength(1);
    expect(
      moneySizeProblems([], entry(`<Money className="text-lg" amount="1" />`))
    ).toHaveLength(1);
  });

  it("reprova o valor num elemento sem tamanho que herda o text-lg do avô", () => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<section className="text-lg"><div className="grid"><MoneyText text="x" /></div></section>`
        )
      )
    ).toHaveLength(1);
  });

  it.each([
    "text-value-md",
    "text-value-sm",
    "text-value-lg",
    "text-value-xl",
    "text-sm",
    "text-xs",
    "text-support",
    "text-section",
    "text-muted-foreground",
  ])("aceita %s", (cls) => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<dd className="font-semibold ${cls}"><MoneyText text="x" /></dd>`
        )
      )
    ).toEqual([]);
  });

  it("aceita o tamanho na peça e o valor sem tamanho", () => {
    expect(
      moneySizeProblems([], entry(`<Money amount="1" size="lg" />`))
    ).toEqual([]);
    expect(
      moneySizeProblems(
        [],
        entry(
          `<dd className="text-lg"><Money amount="1" size="md" /></dd><p><MoneyText text="x" /></p>`
        )
      )
    ).toEqual([]);
  });

  it("o tamanho mais próximo vale: text-sm dentro de text-lg passa", () => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<div className="text-lg"><p className="text-sm"><MoneyText text="x" /></p></div>`
        )
      )
    ).toEqual([]);
  });

  it("um text-lg de um irmão que já fechou não conta", () => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<div><h2 className="text-lg">Título</h2><p><MoneyText text="x" /></p></div>`
        )
      )
    ).toEqual([]);
    expect(
      moneySizeProblems(
        [],
        entry(
          `<div><Icon className="text-lg" /><p><MoneyText text="x" /></p></div>`
        )
      )
    ).toEqual([]);
  });

  it("não lê o texto em comentário", () => {
    const text = `// <dd className="text-lg"><MoneyText text="x" /></dd>
/* <dd className="text-xl"><Money amount="1" /></dd> */
const a = 1;`;
    expect(moneySizeProblems([], entry(text))).toEqual([]);
  });

  it("não reprova a peça dentro de src/ui/", () => {
    expect(
      moneySizeProblems(
        [],
        entry(
          `<dd className="text-lg"><MoneyText text="x" /></dd>`,
          "src/ui/money.tsx"
        )
      )
    ).toEqual([]);
  });

  it("a lista aceita o arquivo pendente e reprova o que já foi limpo ou está fora de ordem", () => {
    const fault = `<dd className="text-lg"><MoneyText text="x" /></dd>`;
    expect(moneySizeProblems(["src/a.tsx"], entry(fault))).toEqual([]);
    expect(moneySizeProblems(["src/a.tsx"], entry("<dd />"))).toHaveLength(1);
    expect(
      moneySizeProblems(
        ["src/b.tsx", "src/a.tsx"],
        [
          { file: "src/a.tsx", text: fault },
          { file: "src/b.tsx", text: fault },
        ]
      )
    ).toEqual(["PENDENTES fora de ordem ou com repetição"]);
  });
});
