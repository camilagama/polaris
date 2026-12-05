import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md, "Texto curto": "Aviso (`Alert`): título de até 4 palavras e 1 frase" and "Título de cartão ou de bloco:
 * até 3 palavras; não repete a tela". The scan reads every `.tsx` of `src/` (tests, the gallery, the offline lab and
 * `server/` excluded, comments blanked) and checks two literals: the text written between `<AlertTitle>` and
 * `</AlertTitle>` (rule A, at most 4 words) and the `title="…"` or `title={"…"}` written on the opening tag of
 * `<BlockHeader` (rule B, at most 3 words). Words are the pieces split by a space after the whitespace is
 * collapsed, as in `button-labels.test.ts`; a final period does not count.
 *
 * What the scan does NOT cover: a title that comes from a constant or an expression (`title={CUSTOMER_HISTORY_TITLE}`,
 * `<AlertTitle>{notice.title}</AlertTitle>`) is not read, because its text is not at the place that is scanned. The
 * guard covers the text written in the screen, which is where a deviation is born.
 *
 * `EXCEPTIONS` is the closed list of the titles over the limit that keep their text until the design decides, with
 * file, text, word count and reason. It only shrinks: an entry that no longer matches a title over the limit fails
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
    file: "src/subscription/subscription-parts.tsx",
    reason:
      "pasta da assinatura, que o arquivo não toca neste PR; encurtar o título é decisão do design",
    rule: "alert",
    text: "Falha ao carregar a assinatura.",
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
const TITLE_START = /(?<=\s)title=/;
const BLOCK_HEADER_OPEN = /<BlockHeader\b/g;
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

/** The literal title of the block header whose opening tag starts at `from`, or null when it comes from an expression. */
function blockTitle(source: string, from: number): string | null {
  const flat = topLevelAttributes(source, from);
  const at = TITLE_START.exec(flat)?.index;
  if (at === undefined) {
    return null;
  }
  const match = TITLE_ATTRIBUTE.exec(
    source.slice(from + at, from + flat.length)
  );
  return match ? (match[1] ?? match[2] ?? null) : null;
}

/** Every literal title of a file's source, with the rule that reads it. */
export function literalTitles(source: string, file: string): Title[] {
  const clean = blankComments(source);
  const alerts = [...clean.matchAll(ALERT_TITLE)].map((match) => ({
    file,
    rule: "alert" as const,
    text: normalize(match[1] ?? ""),
  }));
  const blocks = [...clean.matchAll(BLOCK_HEADER_OPEN)].flatMap((match) => {
    const text = blockTitle(clean, (match.index ?? 0) + match[0].length);
    return text === null
      ? []
      : [{ file, rule: "block" as const, text: normalize(text) }];
  });
  return [...alerts, ...blocks].map((title) => ({
    ...title,
    words: wordCount(title.text),
  }));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return EXCLUDED_DIRS.includes(name) ? [] : sourceFiles(path);
    }
    return TSX.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

const sameTitle = (entry: Exception, title: Title) =>
  entry.file === title.file &&
  entry.rule === title.rule &&
  entry.text === title.text;

const RULE_NAME: Record<Rule, string> = {
  alert: "título de aviso (<AlertTitle>)",
  block: "título de bloco (<BlockHeader title>)",
};

/** What is wrong between the limits, the closed list and the files: titles over the limit off the list, entries that match nothing or miscount, empty reasons, order. */
export function titleProblems(
  exceptions: readonly Exception[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const titles = entries.flatMap((entry) =>
    literalTitles(entry.text, entry.file)
  );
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

  it("a lista de exceções é exatamente estas três, com 5 palavras", () => {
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
        file: "src/subscription/subscription-parts.tsx",
        rule: "alert",
        text: "Falha ao carregar a assinatura.",
        words: 5,
      },
    ]);
  });

  it("lê a árvore: acha títulos de aviso e de bloco escritos no lugar", () => {
    const found = sources.flatMap((entry) =>
      literalTitles(entry.text, entry.file)
    );
    expect(found).toContainEqual({
      file: "src/app-shell/offline-notice.tsx",
      rule: "alert",
      text: "Sem conexão.",
      words: 2,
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

  it("título que vem de constante ou de expressão não é lido", () => {
    expect(run(blockOf("id={ID} title={BLOCK_TITLE}"))).toEqual([]);
    expect(run("<AlertTitle>{notice.title}</AlertTitle>")).toEqual([]);
    expect(run(blockOf('id="a" title={`um dois três quatro`}'))).toEqual([]);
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
