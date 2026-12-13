import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md, "Texto curto": "Aviso (`Alert`): título de até 4 palavras e 1 frase" and "Título de cartão ou de bloco:
 * até 3 palavras; não repete a tela". The scan reads every `.tsx` of `src/` (tests, the gallery, the offline lab and
 * `server/` excluded, comments blanked) and checks two kinds of title: the text written between `<AlertTitle>` and
 * `</AlertTitle>` or written as the `title` of a `<ResultAlert` (rule A, at most 4 words) and the `title="…"` or
 * `title={"…"}` written on the opening tag of `<BlockHeader` (rule B, at most 3 words). Words are the pieces split by a space after the whitespace is
 * collapsed, as in `button-labels.test.ts`; a final period does not count.
 *
 * A title that is a bare identifier (`<AlertTitle>{SESSION_ENDED_TITLE}</AlertTitle>`, `title={QUEUE_SECTION_TITLE}`,
 * `<ResultAlert title={CONNECTION_NOTICE_TITLE}>`)
 * is read too, when the identifier is a constant of literal text: `const NAME = "…";` (double or single quotes, or a
 * template without `${}`, optionally `as const`) declared at the top level of the same file, or `export const` of a
 * file it imports by a relative path or by the `@/` alias (`import { NAME }` or `import { NAME as OTHER }`, one hop,
 * `.ts`, `.tsx` or `index`). The title is counted against the file that draws it, not the one that declares it.
 *
 * What the scan does NOT cover: a title built at run time (`<AlertTitle>{notice.title}</AlertTitle>`, a call, a
 * template with `${}`, a concatenation, a constant that is itself another identifier, a default import or a name
 * re-exported by an `index`) is not read, because its text does not exist before the screen runs. A top-level
 * constant is read even when a parameter of the same name shadows it inside the file; constant titles are written in
 * capitals, so the collision is not expected.
 *
 * `EXCEPTIONS` is the closed list of the titles over the limit that keep their text until the design decides, with
 * file, text, word count and reason. A new entry is a design decision; once listed, the list only shrinks: an entry that no longer matches a title over the limit fails
 * ("tire da lista"), and so does a title over the limit that is not listed.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const MAX_ALERT_WORDS = 4;
const MAX_BLOCK_WORDS = 3;

type Rule = "alert" | "block";

interface Exception {
  file: string;
  reason: string;
  rule: Rule;
  text: string;
  words: number;
}

const EXCEPTIONS: readonly Exception[] = [
  {
    file: "src/dashboard/offline-copy-notice.tsx",
    reason:
      "texto decidido: a frase do aviso de cópia sem contato é a do ADR 0056 e do DESIGN.md, e dois e2e a leem",
    rule: "alert",
    text: "Sem contato com o Polaris.",
    words: 5,
  },
  {
    file: "src/dashboard/result-chain.tsx",
    reason:
      "nome do bloco fixado no DESIGN.md e lido por dois e2e; encurtar é decisão do design",
    rule: "block",
    text: "Como chegamos a este resultado",
    words: 5,
  },
  {
    file: "src/payment-profiles/payment-profile-list.tsx",
    reason:
      "título de bloco vindo de constante (LIST_TITLE) acima do limite; o DESIGN.md o traz como texto final e dois e2e o leem; encurtar é decisão do design",
    rule: "block",
    text: "Formas de receber cadastradas",
    words: 4,
  },
  {
    file: "src/sales/sale-customer-panel.tsx",
    reason:
      "título de bloco vindo de constante (CUSTOMER_HISTORY_TITLE) acima do limite; dois e2e o leem; encurtar é decisão do design",
    rule: "block",
    text: "Histórico do cliente da venda",
    words: 5,
  },
];

const LIMITS: Record<Rule, number> = {
  alert: MAX_ALERT_WORDS,
  block: MAX_BLOCK_WORDS,
};

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const EXCLUDED_DIRS = ["ui-gallery", "offline-poc", "server"];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const WHITESPACE = /\s+/g;
const FINAL_PERIOD = /\.$/;
const JSX_SPACE = String.raw`\{\s*(?:"\s+"|'\s+')\s*\}`;
const JSX_SPACE_EXPRESSION = new RegExp(JSX_SPACE, "g");
const ALERT_TITLE = new RegExp(
  `<AlertTitle(?:\\s[^>]*)?>((?:[^<>{}]|${JSX_SPACE})+)</AlertTitle>`,
  "g"
);
const IDENTIFIER = String.raw`[A-Za-z_]\w*`;
const ALERT_REFERENCE = new RegExp(
  `<AlertTitle(?:\\s[^>]*)?>\\s*\\{\\s*(${IDENTIFIER})\\s*\\}\\s*</AlertTitle>`,
  "g"
);
const TITLE_REFERENCE = new RegExp(`^title=\\{\\s*(${IDENTIFIER})\\s*\\}`);
const IMPORT_NAMES =
  /import\s+(?:type\s+)?(?:[A-Za-z_]\w*\s*,\s*)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g;
const IMPORT_ALIAS = new RegExp(
  `^(?:type\\s+)?(${IDENTIFIER})(?:\\s+as\\s+(${IDENTIFIER}))?$`
);
const TITLE_START = /(?<=\s)title=/;
const BLOCK_HEADER_OPEN = /<BlockHeader\b/g;
const RESULT_ALERT_OPEN = /<ResultAlert\b/g;
const TITLE_ATTRIBUTE = /^title=(?:"([^"]*)"|\{\s*"([^"]*)"\s*\})/;

interface Title {
  file: string;
  rule: Rule;
  text: string;
  words: number;
}

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

const normalize = (text: string) =>
  text.replace(JSX_SPACE_EXPRESSION, " ").replace(WHITESPACE, " ").trim();

const wordCount = (text: string) =>
  normalize(text).replace(FINAL_PERIOD, "").split(" ").length;

/**
 * The attributes of the opening tag that starts at `from`, as the text of its top level only: what sits inside
 * `{…}` is blanked, so a `title=` of a component passed as `aside={…}` is never taken for the block's own.
 */
function topLevelAttributes(source: string, from: number): string {
  let depth = 0;
  let quote = "";
  let result = "";
  for (let index = from; index < source.length; index += 1) {
    const char = source.charAt(index);
    if (quote) {
      result += depth === 0 ? char : " ";
      quote = char === quote ? "" : quote;
    } else if (depth === 0 && (char === '"' || char === "'")) {
      quote = char;
      result += char;
    } else if (char === "{") {
      result += depth === 0 ? char : " ";
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      result += depth === 0 ? char : " ";
    } else if (depth === 0 && char === ">") {
      return result;
    } else {
      result += depth === 0 ? char : " ";
    }
  }
  return result;
}

type Modules = ReadonlyMap<string, string>;

const LITERAL_DECLARATION = (name: string, exported: boolean) =>
  new RegExp(
    `^${exported ? "export\\s+" : "(?:export\\s+)?"}const\\s+${name}(?:\\s*:\\s*string)?\\s*=\\s*(?:"([^"\\\\\\n]*)"|'([^'\\\\\\n]*)'|\`([^\`\\\\$\\n]*)\`)(?:\\s+as\\s+const)?\\s*;`,
    "m"
  );
const MODULE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function literalConstant(
  source: string,
  name: string,
  exported: boolean
): string | null {
  const match = LITERAL_DECLARATION(name, exported).exec(source);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

function importedModule(
  from: string,
  specifier: string,
  modules: Modules
): string | null {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = posix.join("src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = posix.join(dirname(from), specifier);
  } else {
    return null;
  }
  return (
    MODULE_SUFFIXES.map((suffix) => `${base}${suffix}`).find((path) =>
      modules.has(path)
    ) ?? null
  );
}

/** The literal text of the constant `name` as `file` sees it: declared in the file, or exported by a file it imports. */
function resolveConstant(
  name: string,
  file: string,
  modules: Modules
): string | null {
  const source = blankComments(modules.get(file) ?? "");
  for (const match of source.matchAll(IMPORT_NAMES)) {
    for (const part of (match[1] ?? "").split(",")) {
      const names = IMPORT_ALIAS.exec(part.trim());
      if (names && (names[2] ?? names[1]) === name) {
        const target = importedModule(file, match[2] ?? "", modules);
        return target === null
          ? null
          : literalConstant(
              blankComments(modules.get(target) ?? ""),
              names[1] ?? "",
              true
            );
      }
    }
  }
  return literalConstant(source, name, false);
}

/** The text of the `title` of the component whose opening tag starts at `from`: written there, or a constant resolved by `resolve`; null when it is neither. */
function openingTagTitle(
  source: string,
  from: number,
  resolve: (name: string) => string | null
): string | null {
  const flat = topLevelAttributes(source, from);
  const at = TITLE_START.exec(flat)?.index;
  if (at === undefined) {
    return null;
  }
  const attribute = source.slice(from + at, from + flat.length);
  const match = TITLE_ATTRIBUTE.exec(attribute);
  if (match) {
    return match[1] ?? match[2] ?? null;
  }
  const reference = TITLE_REFERENCE.exec(attribute)?.[1];
  return reference === undefined ? null : resolve(reference);
}

/** Every title of a file's source that has its text before the screen runs, with the rule that reads it. */
export function literalTitles(
  source: string,
  file: string,
  modules: Modules = new Map()
): Title[] {
  const clean = blankComments(source);
  const resolve = (name: string) =>
    resolveConstant(name, file, new Map(modules).set(file, source));
  const alerts = [...clean.matchAll(ALERT_TITLE)].map((match) => ({
    file,
    rule: "alert" as const,
    text: normalize(match[1] ?? ""),
  }));
  const alertConstants = [...clean.matchAll(ALERT_REFERENCE)].flatMap(
    (match) => {
      const text = resolve(match[1] ?? "");
      return text === null
        ? []
        : [{ file, rule: "alert" as const, text: normalize(text) }];
    }
  );
  const titlesOf = (open: RegExp, rule: Rule) =>
    [...clean.matchAll(open)].flatMap((match) => {
      const text = openingTagTitle(
        clean,
        (match.index ?? 0) + match[0].length,
        resolve
      );
      return text === null ? [] : [{ file, rule, text: normalize(text) }];
    });
  const resultAlerts = titlesOf(RESULT_ALERT_OPEN, "alert");
  const blocks = titlesOf(BLOCK_HEADER_OPEN, "block");
  return [...alerts, ...alertConstants, ...resultAlerts, ...blocks].map(
    (title) => ({
      ...title,
      words: wordCount(title.text),
    })
  );
}

const SOURCE = /\.tsx?$/;
const TEST_SOURCE = /\.test\.tsx?$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return SOURCE.test(name) && !TEST_SOURCE.test(name) ? [path] : [];
  });
}

const isScanned = (file: string) =>
  TSX.test(file) &&
  !TEST_FILE.test(file) &&
  !file.split("/").some((part) => EXCLUDED_DIRS.includes(part));

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

const modulesOf = (entries: readonly { file: string; text: string }[]) =>
  new Map(entries.map((entry) => [entry.file, entry.text]));

const scannedTitles = (entries: readonly { file: string; text: string }[]) => {
  const modules = modulesOf(entries);
  return entries
    .filter((entry) => isScanned(entry.file))
    .flatMap((entry) => literalTitles(entry.text, entry.file, modules));
};

const sameTitle = (entry: Exception, title: Title) =>
  entry.file === title.file &&
  entry.rule === title.rule &&
  entry.text === title.text;

const RULE_NAME: Record<Rule, string> = {
  alert: "título de aviso (<AlertTitle> ou <ResultAlert title>)",
  block: "título de bloco (<BlockHeader title>)",
};

/** What is wrong between the limits, the closed list and the files: titles over the limit off the list, entries that match nothing or miscount, empty reasons, order. */
export function titleProblems(
  exceptions: readonly Exception[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const titles = scannedTitles(entries);
  const over = titles.filter((title) => title.words > LIMITS[title.rule]);
  const keys = exceptions.map((entry) => `${entry.file}\0${entry.text}`);
  return [
    ...over
      .filter((title) => !exceptions.some((entry) => sameTitle(entry, title)))
      .map(
        (title) =>
          `${title.file}: ${RULE_NAME[title.rule]} "${title.text}" tem ${title.words} palavras e o limite é ${LIMITS[title.rule]} (DESIGN.md, "Texto curto")`
      ),
    ...exceptions
      .filter((entry) => !over.some((title) => sameTitle(entry, title)))
      .map(
        (entry) =>
          `${entry.file}: a exceção "${entry.text}" já está limpa ou não existe mais; tire da lista`
      ),
    ...exceptions
      .filter((entry) =>
        over.some(
          (title) => sameTitle(entry, title) && title.words !== entry.words
        )
      )
      .map(
        (entry) =>
          `${entry.file}: a exceção "${entry.text}" diz ${entry.words} palavras e o título tem outra contagem; ajuste`
      ),
    ...exceptions
      .filter((entry) => entry.reason.trim() === "")
      .map(
        (entry) => `${entry.file}: a exceção "${entry.text}" está sem motivo`
      ),
    ...(keys.every((key, index) => index === 0 || (keys[index - 1] ?? "") < key)
      ? []
      : ["EXCEPTIONS fora de ordem ou com repetição"]),
  ];
}

describe("título de aviso até 4 palavras e de bloco até 3 (DESIGN.md)", () => {
  it("nenhum título literal de src/ passa do limite fora da lista, e a lista é exata", () => {
    expect(titleProblems(EXCEPTIONS, sources)).toEqual([]);
  });

  it("a lista de exceções é exatamente estas quatro, com as palavras contadas", () => {
    expect(
      EXCEPTIONS.map(({ file, rule, text, words }) => ({
        file,
        rule,
        text,
        words,
      }))
    ).toEqual([
      {
        file: "src/dashboard/offline-copy-notice.tsx",
        rule: "alert",
        text: "Sem contato com o Polaris.",
        words: 5,
      },
      {
        file: "src/dashboard/result-chain.tsx",
        rule: "block",
        text: "Como chegamos a este resultado",
        words: 5,
      },
      {
        file: "src/payment-profiles/payment-profile-list.tsx",
        rule: "block",
        text: "Formas de receber cadastradas",
        words: 4,
      },
      {
        file: "src/sales/sale-customer-panel.tsx",
        rule: "block",
        text: "Histórico do cliente da venda",
        words: 5,
      },
    ]);
  });

  it("lê a árvore: acha títulos de aviso e de bloco escritos no lugar", () => {
    const found = scannedTitles(sources);
    expect(found).toContainEqual({
      file: "src/app-shell/offline-notice.tsx",
      rule: "alert",
      text: "Sem conexão.",
      words: 2,
    });
    expect(found).toContainEqual({
      file: "src/dashboard/offline-copy-notice.tsx",
      rule: "alert",
      text: "Sem contato com o Polaris.",
      words: 5,
    });
    expect(found).toContainEqual({
      file: "src/sales/sale-timeline.tsx",
      rule: "block",
      text: "Linha do tempo",
      words: 3,
    });
    expect(found).toContainEqual({
      file: "src/sales/offline-sale-panels.tsx",
      rule: "block",
      text: "Guardadas neste aparelho",
      words: 3,
    });
  });
});

describe("controle plantado da regra dos títulos", () => {
  const fresh = "src/x/new.tsx";
  const run = (text: string, exceptions: readonly Exception[] = []) =>
    titleProblems(exceptions, [{ file: fresh, text }]);
  const alertOf = (title: string) =>
    `<Alert><AlertTitle>${title}</AlertTitle></Alert>`;
  const blockOf = (attributes: string) =>
    `<Block><BlockHeader ${attributes} /></Block>`;

  it("AlertTitle de 5 palavras reprova e nomeia o arquivo e o texto; o de 4 passa", () => {
    const problems = run(alertOf("Não deu para salvar agora."));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(fresh);
    expect(problems[0]).toContain("Não deu para salvar agora.");
    expect(problems[0]).toContain("5 palavras");
    expect(run(alertOf("Não deu para salvar."))).toEqual([]);
  });

  it("BlockHeader de 4 palavras reprova e nomeia o arquivo e o texto; o de 3 passa", () => {
    const problems = run(blockOf('id="a" title="Meta do mês de dezembro"'));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(fresh);
    expect(problems[0]).toContain("Meta do mês de dezembro");
    expect(problems[0]).toContain("limite é 3");
    expect(run(blockOf('id="a" title="Meta do mês"'))).toEqual([]);
  });

  it("título em duas linhas conta como o texto inteiro", () => {
    const wrapped =
      "<AlertTitle>\n  Não deu para\n  salvar agora\n</AlertTitle>";
    expect(run(wrapped)).toHaveLength(1);
    const split = '<AlertTitle>Não deu{" "}para salvar{" "}agora</AlertTitle>';
    expect(run(split)).toHaveLength(1);
  });

  it("título comentado não conta", () => {
    expect(
      run("{/* <AlertTitle>Não deu para salvar agora.</AlertTitle> */}")
    ).toEqual([]);
    expect(
      run(`// <BlockHeader id="a" title="Meta do mês de dezembro" />`)
    ).toEqual([]);
  });

  it('title={"…"} conta, e o atributo antes do title, com > dentro de chaves, não o esconde', () => {
    expect(
      run(blockOf('id="a" title={"Meta do mês de dezembro"}'))
    ).toHaveLength(1);
    expect(
      run(
        blockOf(
          'aside={<Count n={1} />} action={() => <b>x</b>} id="a" title="Meta do mês de dezembro"'
        )
      )
    ).toHaveLength(1);
  });

  it("title de outro componente dentro de aside={…} não é o do bloco", () => {
    expect(
      run(
        blockOf(
          'aside={<Other title="um dois três quatro cinco" />} id="a" title="Meta"'
        )
      )
    ).toEqual([]);
  });

  it("título que vem de expressão não é lido", () => {
    expect(run(blockOf("id={ID} title={block.title}"))).toEqual([]);
    expect(run("<AlertTitle>{notice.title}</AlertTitle>")).toEqual([]);
    expect(run("<AlertTitle>{title()}</AlertTitle>")).toEqual([]);
    expect(run(blockOf('id="a" title={`um dois três quatro`}'))).toEqual([]);
    expect(run(blockOf("id={ID} title={BLOCK_TITLE}"))).toEqual([]);
  });

  it("o ponto final não conta como palavra", () => {
    expect(run(alertOf("Não deu para salvar."))).toEqual([]);
  });

  const listed: Exception = {
    file: fresh,
    reason: "decisão pendente",
    rule: "alert",
    text: "Não deu para salvar agora.",
    words: 5,
  };

  it("a exceção listada deixa o título de 5 palavras passar", () => {
    expect(run(alertOf("Não deu para salvar agora."), [listed])).toEqual([]);
  });

  it("a exceção que já não existe reprova com tire da lista", () => {
    const problems = run(alertOf("Não deu para salvar."), [listed]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("tire da lista");
  });

  it("a exceção de um arquivo sem título longo reprova como já limpa", () => {
    const problems = titleProblems(
      [{ ...listed, file: "src/y/clean.tsx" }],
      [{ file: "src/y/clean.tsx", text: "<p>sem título</p>" }]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("já está limpa");
  });

  it("a exceção de outro arquivo não cobre este e reprova os dois lados", () => {
    expect(
      run(alertOf("Não deu para salvar agora."), [
        { ...listed, file: "src/y/other.tsx" },
      ])
    ).toHaveLength(2);
  });

  it("a exceção de regra diferente não cobre o título", () => {
    expect(
      run(alertOf("Não deu para salvar agora."), [{ ...listed, rule: "block" }])
    ).toHaveLength(2);
  });

  it("a exceção com contagem errada, sem motivo ou fora de ordem reprova", () => {
    const text = alertOf("Não deu para salvar agora.");
    expect(run(text, [{ ...listed, words: 6 }])).toHaveLength(1);
    expect(run(text, [{ ...listed, reason: "  " }])).toHaveLength(1);
    const second = "<AlertTitle>Não deu para salvar tudo hoje</AlertTitle>";
    const both = titleProblems(
      [listed, { ...listed, text: "Não deu para salvar tudo hoje", words: 6 }],
      [{ file: fresh, text: text + second }]
    );
    expect(both).toEqual([]);
    const reversed = titleProblems(
      [{ ...listed, text: "Não deu para salvar tudo hoje", words: 6 }, listed],
      [{ file: fresh, text: text + second }]
    );
    expect(reversed).toEqual(["EXCEPTIONS fora de ordem ou com repetição"]);
  });
});

describe("controle plantado dos títulos vindos de constante", () => {
  const screen = "src/x/new.tsx";
  const LONG_ALERT = "Não deu para salvar agora.";
  const LONG_BLOCK = "Meta do mês de dezembro";
  const run = (
    text: string,
    others: Record<string, string> = {},
    exceptions: readonly Exception[] = []
  ) =>
    titleProblems(exceptions, [
      { file: screen, text },
      ...Object.entries(others).map(([file, source]) => ({
        file,
        text: source,
      })),
    ]);
  const alertUse = "<AlertTitle>{NOTICE_TITLE}</AlertTitle>";
  const blockUse = '<BlockHeader id="a" title={SECTION_TITLE} />';

  it("constante local de aviso acima do limite reprova na tela que a usa; a de 4 palavras passa", () => {
    const problems = run(
      `const NOTICE_TITLE = "${LONG_ALERT}";\nexport const A = () => ${alertUse};`
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(screen);
    expect(problems[0]).toContain(LONG_ALERT);
    expect(problems[0]).toContain("5 palavras");
    expect(
      run(`const NOTICE_TITLE = "Não deu para salvar.";\n${alertUse}`)
    ).toEqual([]);
  });

  it("constante local de bloco acima do limite reprova; exportada, entre aspas simples ou de crase sem interpolação também", () => {
    for (const declaration of [
      `const SECTION_TITLE = "${LONG_BLOCK}";`,
      `export const SECTION_TITLE = "${LONG_BLOCK}";`,
      `const SECTION_TITLE = '${LONG_BLOCK}';`,
      `const SECTION_TITLE = \`${LONG_BLOCK}\`;`,
      `const SECTION_TITLE: string = "${LONG_BLOCK}";`,
      `const SECTION_TITLE = "${LONG_BLOCK}" as const;`,
      `const SECTION_TITLE =\n  "${LONG_BLOCK}";`,
    ]) {
      const problems = run(`${declaration}\n${blockUse}`);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(LONG_BLOCK);
      expect(problems[0]).toContain("limite é 3");
    }
    expect(run(`const SECTION_TITLE = "Meta do mês";\n${blockUse}`)).toEqual(
      []
    );
  });

  it("title={NOME} com espaços dentro das chaves e com o atributo entre outros também é lido", () => {
    const declaration = `const SECTION_TITLE = "${LONG_BLOCK}";`;
    expect(
      run(
        `${declaration}\n<BlockHeader aside={<Count n={1} />} id="a" title={ SECTION_TITLE } />`
      )
    ).toHaveLength(1);
    expect(
      run(
        `const NOTICE_TITLE = "${LONG_ALERT}";\n<AlertTitle>\n  {NOTICE_TITLE}\n</AlertTitle>`
      )
    ).toHaveLength(1);
  });

  it("constante importada por caminho relativo reprova nos dois casos, com e sem index", () => {
    const named = `import { NOTICE_TITLE } from "./texts";\n${alertUse}`;
    const problems = run(named, {
      "src/x/texts.ts": `export const NOTICE_TITLE = "${LONG_ALERT}";`,
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(screen);
    expect(problems[0]).toContain(LONG_ALERT);
    expect(
      run(`import { SECTION_TITLE } from "../y/model";\n${blockUse}`, {
        "src/y/model/index.ts": `export const SECTION_TITLE = "${LONG_BLOCK}";`,
      })
    ).toHaveLength(1);
    expect(
      run(`import { SECTION_TITLE } from "./panel";\n${blockUse}`, {
        "src/x/panel.tsx": `export const SECTION_TITLE = "${LONG_BLOCK}";`,
      })
    ).toHaveLength(1);
  });

  it("constante importada pelo alias @/ reprova; a de 3 palavras passa", () => {
    const use = `import { SECTION_TITLE } from "@/lib/section-text";\n${blockUse}`;
    expect(
      run(use, {
        "src/lib/section-text.ts": `export const SECTION_TITLE = "${LONG_BLOCK}";`,
      })
    ).toHaveLength(1);
    expect(
      run(use, {
        "src/lib/section-text.ts":
          'export const SECTION_TITLE = "Meta do mês";',
      })
    ).toEqual([]);
  });

  it("import com as e import de tipo trazem o nome certo; o outro nome do mesmo arquivo não conta", () => {
    const aliased = `import { type Other, SECTION_TITLE as BLOCK_NAME } from "./texts";\n<BlockHeader id="a" title={BLOCK_NAME} />`;
    const texts = {
      "src/x/texts.ts": `export const OTHER = "um";\nexport const SECTION_TITLE = "${LONG_BLOCK}";`,
    };
    expect(run(aliased, texts)).toHaveLength(1);
    expect(
      run(aliased, {
        "src/x/texts.ts": `export const OTHER = "um";\nexport const SECTION_TITLE = "Meta";`,
      })
    ).toEqual([]);
  });

  it("a exceção listada cobre a constante pela tela que a usa; sem o título longo ela reprova como limpa", () => {
    const text = `const NOTICE_TITLE = "${LONG_ALERT}";\n${alertUse}`;
    const listed: Exception = {
      file: screen,
      reason: "decisão pendente",
      rule: "alert",
      text: LONG_ALERT,
      words: 5,
    };
    expect(run(text, {}, [listed])).toEqual([]);
    const cleaned = run(
      `const NOTICE_TITLE = "Não deu para salvar.";\n${alertUse}`,
      {},
      [listed]
    );
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toContain("tire da lista");
  });

  it("título montado em tempo de execução é ignorado", () => {
    const long = "um dois três quatro cinco seis";
    const built = [
      `const NOTICE_TITLE = \`${long} \${name}\`;`,
      `const NOTICE_TITLE = "um dois três " + "quatro cinco seis";`,
      `const NOTICE_TITLE = text("${long}");`,
      `const NOTICE_TITLE = ["${long}"].join(" ");`,
      "const NOTICE_TITLE = OTHER_TITLE;",
      `const NOTICE_TITLE = cond ? "${long}" : "seis";`,
      `function f(NOTICE_TITLE: string) { return "${long}"; }`,
    ];
    for (const declaration of built) {
      expect(run(`${declaration}\n${alertUse}`)).toEqual([]);
      expect(
        run(
          `${declaration.replace("NOTICE_TITLE", "SECTION_TITLE")}\n${blockUse}`
        )
      ).toEqual([]);
    }
    expect(
      run(`import { NOTICE_TITLE } from "./texts";\n${alertUse}`, {
        "src/x/texts.ts": `export const NOTICE_TITLE = \`${long} \${name}\`;`,
      })
    ).toEqual([]);
  });

  it("nome sem literal à vista (propriedade, import de pacote, sem módulo, sem export, default, recuado) é ignorado", () => {
    const long = `"${LONG_ALERT}"`;
    expect(run(`${alertUse}`)).toEqual([]);
    expect(
      run(`import { NOTICE_TITLE } from "pacote";\n${alertUse}`, {
        "src/x/pacote.ts": `export const NOTICE_TITLE = ${long};`,
      })
    ).toEqual([]);
    expect(
      run(`import { NOTICE_TITLE } from "./texts";\n${alertUse}`, {
        "src/x/texts.ts": `const NOTICE_TITLE = ${long};`,
      })
    ).toEqual([]);
    expect(
      run(`import { NOTICE_TITLE } from "./ausente";\n${alertUse}`)
    ).toEqual([]);
    expect(
      run(`import NOTICE_TITLE from "./texts";\n${alertUse}`, {
        "src/x/texts.ts": `export const NOTICE_TITLE = ${long};`,
      })
    ).toEqual([]);
    expect(
      run(`export const t = { NOTICE_TITLE: ${long} };\n${alertUse}`)
    ).toEqual([]);
    expect(run(`  const NOTICE_TITLE = ${long};\n${alertUse}`)).toEqual([]);
  });

  it("AlertTitle com atributos, constante com escape ou import misto de default e nome", () => {
    expect(
      run(
        `const NOTICE_TITLE = "${LONG_ALERT}";\n<AlertTitle className="x" id="y">{NOTICE_TITLE}</AlertTitle>`
      )
    ).toHaveLength(1);
    expect(
      run(
        `const NOTICE_TITLE = "Não \\"deu\\" para salvar agora.";\n${alertUse}`
      )
    ).toEqual([]);
    expect(
      run(`import Texts, { NOTICE_TITLE } from "./texts";\n${alertUse}`, {
        "src/x/texts.ts": `export const NOTICE_TITLE = "${LONG_ALERT}";`,
      })
    ).toHaveLength(1);
    expect(
      run(`/*\nimport { NOTICE_TITLE } from "./texts";\n*/\n${alertUse}`, {
        "src/x/texts.ts": `export const NOTICE_TITLE = "${LONG_ALERT}";`,
      })
    ).toEqual([]);
  });

  it("constante comentada não conta, nem a declarada em comentário do módulo importado", () => {
    expect(
      run(`/*\nconst NOTICE_TITLE = "${LONG_ALERT}";\n*/\n${alertUse}`)
    ).toEqual([]);
    expect(
      run(`import { NOTICE_TITLE } from "./texts";\n${alertUse}`, {
        "src/x/texts.ts": `/*\nexport const NOTICE_TITLE = "${LONG_ALERT}";\n*/`,
      })
    ).toEqual([]);
  });

  it("só a tela .tsx fora das pastas excluídas é varrida; o módulo de texto .ts não vira título", () => {
    expect(
      run("<p>sem título</p>", {
        "src/x/texts.ts": `export const OTHER = "${LONG_ALERT}";\n<AlertTitle>${LONG_ALERT}</AlertTitle>`,
        "src/ui-gallery/g.tsx": `<AlertTitle>${LONG_ALERT}</AlertTitle>`,
        "src/x/new.test.tsx": `<AlertTitle>${LONG_ALERT}</AlertTitle>`,
      })
    ).toEqual([]);
  });

  it("lê a árvore: acha títulos de constante local e importada", () => {
    const found = scannedTitles(sources);
    expect(found).toContainEqual({
      file: "src/app-shell/connection-required-notice.tsx",
      rule: "alert",
      text: "Sem conexão.",
      words: 2,
    });
    expect(found).toContainEqual({
      file: "src/app-shell/session-ended-notice.tsx",
      rule: "alert",
      text: "Sua sessão acabou",
      words: 3,
    });
    expect(found).toContainEqual({
      file: "src/sales/sale-customer-panel.tsx",
      rule: "block",
      text: "Histórico do cliente da venda",
      words: 5,
    });
  });
});
