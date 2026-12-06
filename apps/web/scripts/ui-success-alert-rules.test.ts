import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { blankComments, braceRanges, jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md "Ícone do aviso (Alert)": the success notice is `Alert variant="success"` with `CircleCheckIcon`, and every
 * screen draws it with `ResultAlert tone="success"` (`ui/result-notice.tsx`), which picks the variant and the icon.
 * The scan reads every production `.tsx` of `src/` and fails on an `<Alert>` written by hand outside the two pieces
 * in `HOME_OF_THE_PIECE`, in either way: `variant="success"` (a literal, or a quoted `success` inside a `variant={…}`
 * expression) or a `CircleCheckIcon` inside the `<Alert>`. There is no list of exceptions: a success notice that is
 * not a `ResultAlert` is a fault.
 *
 * An `Alert` renamed on import (`Alert as Notice`) or imported as a namespace (`import * as`) outside the pieces is
 * a fault too, since the scan reads only the name `<Alert`. Comments are read only in code: `//` in the text of an element
 * (`<p>a // b</p>`) is text, so an `<Alert>` after it on the line is still read. An icon held in a variable of the same
 * file (`const Icon = ok ? CircleCheckIcon : …` with `<Icon />` inside the `<Alert>`) counts as the icon, only inside the
 * `{...}` block where it is declared (two components with their own `const Icon` do not share it; at the top level the
 * block is the whole file). Limits: a `var` declared in a nested block and used outside it is not seen outside, the block reader skips quotes, backticks and the text of elements (`d'água`) but not a regex literal with a quote or brace in it (`/[{]/`), which can widen the scope, an
 * icon renamed on import is not resolved, neither is one reached through an object lookup (`ICONS[tone]`), a
 * variable of another file or a declaration with a call, an arrow or an object between the `=` and the icon, neither is a `variant` that is not a quoted string (`variant={TONE[tone]}`) nor a spread (`{...{ variant }}`), and a
 * quoted `success` anywhere in a `variant={…}` expression counts, even in a comparison, which errs to the safe side.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const HOME_OF_THE_PIECE: readonly string[] = [
  "src/ui/alert.tsx",
  "src/ui/result-notice.tsx",
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const OPEN = /<Alert(?=[\s>/])|<\/Alert>/g;
const SUCCESS_ICON = /<CircleCheckIcon(?=[\s/>])/;
const ALERT_ALIAS = /import\s*\{[^}]*\bAlert\s+as\s+\w+/;
const ALERT_NAMESPACE =
  /import\s*\*\s*as\s+\w+\s+from\s*["'][^"']*\/ui\/alert["']/;
const SUCCESS_VARIANT =
  /\bvariant=(?:"success"|'success'|\{[^}]*["'`]success["'`])/;

const ICON_VARIABLE =
  /\b(?:const|let|var)\s+([A-Z][\w$]*)\s*(?::[^=;]+)?=[^;(){}]*\bCircleCheckIcon\b/g;

/** Whether the contents of an `<Alert>` draw `CircleCheckIcon`, directly or through a component variable of its scope that holds it (`const Icon = ok ? CircleCheckIcon : …`, then `<Icon />`). */
function drawsSuccessIcon(content: string, variables: readonly string[]) {
  return (
    SUCCESS_ICON.test(content) ||
    variables.some((name) => new RegExp(`<${name}(?=[\\s/>])`).test(content))
  );
}

/** The `[open, close]` of every `{...}` in code (strings, templates and the text of elements skipped); the block that holds a declaration is the smallest one around it. The text is read inside a `{...}` of its own, the only place where `braceRanges` reads strings and the text of elements as `jsx-tag-end` tells them apart. */
function blockRanges(text: string): [number, number][] {
  return braceRanges(`{${text}}`)
    .map(([open, close]): [number, number] => [open - 1, close - 1])
    .filter(([open]) => open >= 0);
}

interface IconVariable {
  end: number;
  name: string;
  start: number;
}

/** Each icon variable with the range of the block where it is declared (the whole file at the top level). */
function iconVariables(text: string): IconVariable[] {
  const blocks = blockRanges(text);
  return [...text.matchAll(ICON_VARIABLE)].map((match) => {
    const [around] = blocks
      .filter(([open, close]) => open < match.index && match.index < close)
      .sort((a, b) => b[0] - a[0]);
    return {
      end: around?.[1] ?? text.length,
      name: match[1] ?? "",
      start: around?.[0] ?? 0,
    };
  });
}

interface AlertNode {
  at: number;
  content: string;
  tag: string;
}

/** Every `<Alert …>` with its opening tag and contents (empty when self-closing), the nested ones counted inside the outer one. */
function alertNodes(source: string): AlertNode[] {
  const text = blankComments(source);
  const nodes: AlertNode[] = [];
  const stack: { from: number; tag: string }[] = [];
  for (const match of text.matchAll(OPEN)) {
    if (match[0] === "</Alert>") {
      const open = stack.pop();
      if (open) {
        nodes.push({
          at: open.from,
          content: text.slice(open.from, match.index),
          tag: open.tag,
        });
      }
    } else {
      const end = jsxTagEnd(text, match.index + match[0].length);
      const tag = text.slice(match.index, end + 1);
      if (text[end - 1] === "/") {
        nodes.push({ at: match.index, content: "", tag });
      } else {
        stack.push({ from: end + 1, tag });
      }
    }
  }
  return nodes;
}

/** The two ways a source writes a success notice by hand: how many alerts carry the variant, how many the icon. */
export function handWrittenSuccess(source: string): {
  icon: number;
  variant: number;
} {
  const nodes = alertNodes(source);
  const variables = iconVariables(blankComments(source));
  return {
    icon: nodes.filter(({ at, content }) =>
      drawsSuccessIcon(
        content,
        variables
          .filter(({ start, end }) => start < at && at < end)
          .map(({ name }) => name)
      )
    ).length,
    variant: nodes.filter(({ tag }) => SUCCESS_VARIANT.test(tag)).length,
  };
}

interface Entry {
  file: string;
  text: string;
}

/** What is wrong between the rule and the files. */
export function successProblems(entries: readonly Entry[]): string[] {
  const problems: string[] = [];
  for (const { file, text } of entries) {
    if (HOME_OF_THE_PIECE.includes(file)) {
      continue;
    }
    if (
      ALERT_ALIAS.test(blankComments(text)) ||
      ALERT_NAMESPACE.test(blankComments(text))
    ) {
      problems.push(
        `${file}: Alert renomeado ou importado como namespace; importe \`Alert\` pelo nome e use o ResultAlert para o sucesso`
      );
    }
    const { icon, variant } = handWrittenSuccess(text);
    if (variant > 0) {
      problems.push(
        `${file}: ${variant} <Alert variant="success"> à mão; use o ResultAlert tone="success" de ui/result-notice.tsx`
      );
    }
    if (icon > 0) {
      problems.push(
        `${file}: ${icon} <Alert> com CircleCheckIcon à mão; use o ResultAlert tone="success" de ui/result-notice.tsx`
      );
    }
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

describe("aviso de sucesso (ResultAlert)", () => {
  it("nenhum arquivo de src/ escreve o aviso de sucesso à mão", () => {
    expect(successProblems(sources)).toEqual([]);
  });

  it("as peças existem e a varredura leu os arquivos", () => {
    const files = new Set(sources.map((entry) => entry.file));
    for (const home of HOME_OF_THE_PIECE) {
      expect(files.has(home)).toBe(true);
    }
    expect(sources.length).toBeGreaterThan(100);
  });
});

describe("controle plantado do aviso de sucesso", () => {
  const entry = (text: string, file = "src/a.tsx"): Entry[] => [{ file, text }];
  const byVariant = `<Alert variant="success"><AlertDescription>Feito.</AlertDescription></Alert>`;
  const byIcon = `<Alert><CircleCheckIcon aria-hidden="true" /><AlertDescription>Feito.</AlertDescription></Alert>`;

  it("reprova o arquivo novo com o variant success à mão e o nomeia", () => {
    const problems = successProblems(entry(byVariant, "src/novo/tela.tsx"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/novo/tela.tsx");
  });

  it("reprova o Alert com CircleCheckIcon dentro e o nomeia", () => {
    const problems = successProblems(entry(byIcon, "src/novo/tela.tsx"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/novo/tela.tsx");
  });

  it("lê o variant success com outros atributos, aspas simples e expressão", () => {
    for (const tag of [
      `<Alert className="has-[>svg]:gap-2" ref={ref} variant="success">`,
      `<Alert variant='success'>`,
      `<Alert variant={ok ? "success" : "warning"}>`,
      "<Alert variant={ok ? `success` : `warning`}>",
    ]) {
      expect(
        handWrittenSuccess(
          `${tag}<AlertDescription>x</AlertDescription></Alert>`
        ).variant
      ).toBe(1);
    }
  });

  it("lê o Alert que não fecha com tag própria", () => {
    expect(handWrittenSuccess(`<Alert variant="success" />`).variant).toBe(1);
  });

  it("não deixa o Alert aninhado esconder o de fora", () => {
    const outer = `<Alert variant="warning"><AlertDescription><Alert variant="success"><AlertDescription>b</AlertDescription></Alert></AlertDescription></Alert>`;
    expect(handWrittenSuccess(outer)).toEqual({ icon: 0, variant: 1 });
    const nestedIcon = `<Alert variant="warning"><AlertDescription><Alert><CircleCheckIcon /></Alert></AlertDescription></Alert>`;
    expect(handWrittenSuccess(nestedIcon).icon).toBe(2);
  });

  it("conta cada aviso do arquivo", () => {
    expect(successProblems(entry(`${byVariant}\n${byIcon}`))).toHaveLength(2);
    expect(handWrittenSuccess(`${byVariant}\n${byVariant}`).variant).toBe(2);
  });

  it("não conta o aviso comentado nem o texto que diz success", () => {
    expect(successProblems(entry(`// ${byVariant}\n/* ${byIcon} */`))).toEqual(
      []
    );
    expect(
      successProblems(
        entry(
          `<Alert variant="warning"><AlertDescription>variant="success" CircleCheckIcon</AlertDescription></Alert>`
        )
      )
    ).toEqual([]);
  });

  it("o // do texto de JSX não é comentário: o Alert depois dele, na linha, é lido", () => {
    for (const before of [
      "<p>a // b</p>",
      "<a>https://x</a>",
      "<p>a /* b */</p>",
    ]) {
      expect(handWrittenSuccess(`${before} ${byVariant}`).variant).toBe(1);
      expect(handWrittenSuccess(`${before} ${byIcon}`).icon).toBe(1);
    }
    expect(successProblems(entry(`<p>a // b</p> ${byVariant}`))).toHaveLength(
      1
    );
  });

  it("lê o ícone guardado numa variável do mesmo arquivo", () => {
    const declare = "const Icon = ok ? CircleCheckIcon : CircleAlertIcon;";
    const alert = `<Alert><Icon aria-hidden="true" /><AlertDescription>x</AlertDescription></Alert>`;
    expect(handWrittenSuccess(`${declare}\n${alert}`).icon).toBe(1);
    expect(
      handWrittenSuccess(
        "let Glyph = CircleCheckIcon;\n<Alert><Glyph /></Alert>"
      ).icon
    ).toBe(1);
    expect(successProblems(entry(`${declare}\n${alert}`))).toHaveLength(1);
    expect(
      handWrittenSuccess(
        "const Icon: LucideIcon = ok\n  ? CircleCheckIcon\n  : CircleAlertIcon;\n<Alert><Icon /></Alert>"
      ).icon
    ).toBe(1);
  });

  it("a variável do ícone não reprova fora do Alert, com outro ícone nem comentada", () => {
    const declare = "const Icon = ok ? CircleCheckIcon : CircleAlertIcon;";
    expect(handWrittenSuccess(`${declare}\n<p><Icon /></p>`).icon).toBe(0);
    expect(
      handWrittenSuccess(
        "const Panel = () => (<p><CircleCheckIcon /></p>);\n<Alert><Panel /></Alert>"
      ).icon
    ).toBe(0);
    expect(
      handWrittenSuccess(
        "const Icon = ok ? CircleAlertIcon : TriangleAlertIcon;\n<Alert><Icon /></Alert>"
      ).icon
    ).toBe(0);
    expect(
      handWrittenSuccess(`// ${declare}\n<Alert><Icon /></Alert>`).icon
    ).toBe(0);
    expect(
      handWrittenSuccess(`${declare}\n<Alert><IconOther /></Alert>`).icon
    ).toBe(0);
  });

  it("a variável do ícone vale só no bloco onde foi declarada", () => {
    const success = `const Done = () => {
  const Icon = ok ? CircleCheckIcon : CircleAlertIcon;
  return <p><Icon /></p>;
};`;
    const warning = `const Warn = () => {
  const Icon = TriangleAlertIcon;
  return <Alert variant="warning"><Icon /></Alert>;
};`;
    expect(handWrittenSuccess(`${success}\n${warning}`).icon).toBe(0);
    expect(handWrittenSuccess(`${warning}\n${success}`).icon).toBe(0);
    expect(successProblems(entry(`${success}\n${warning}`))).toEqual([]);

    const flagged = `const Done = () => {
  const Icon = ok ? CircleCheckIcon : CircleAlertIcon;
  return <Alert><Icon /></Alert>;
};`;
    expect(handWrittenSuccess(`${flagged}\n${warning}`).icon).toBe(1);
    expect(handWrittenSuccess(`${warning}\n${flagged}`).icon).toBe(1);
  });

  it("a variável do ícone no topo do arquivo vale nos componentes dele, a de um bloco interno não vaza", () => {
    const top = "const Icon = ok ? CircleCheckIcon : CircleAlertIcon;";
    const inner = "const A = () => { return <Alert><Icon /></Alert>; };";
    expect(handWrittenSuccess(`${top}\n${inner}`).icon).toBe(1);
    const nested = `const A = () => {
  if (ok) {
    const Icon = CircleCheckIcon;
    log(Icon);
  }
  return <Alert><Icon /></Alert>;
};`;
    expect(handWrittenSuccess(nested).icon).toBe(0);
    const stringBrace = `const A = () => {
  const label = "{";
  const Icon = CircleCheckIcon;
  return <Alert><Icon /></Alert>;
};`;
    expect(handWrittenSuccess(stringBrace).icon).toBe(1);
  });

  it("o apóstrofo de texto de JSX não abre string: a chave que fecha o bloco na mesma linha é lida", () => {
    const done = `const Done = () => { const Icon = CircleCheckIcon; return <p><Icon /> copo d'água</p>; };`;
    const warn = `const Warn = () => { return <Alert variant="warning"><Icon /></Alert>; };`;
    expect(handWrittenSuccess(`${done}\n${warn}`).icon).toBe(0);
    const flagged = `const Done = () => { const Icon = CircleCheckIcon; return <Alert><Icon /> copo d'água</Alert>; };`;
    expect(handWrittenSuccess(`${flagged}\n${warn}`).icon).toBe(1);
  });

  it("aceita o ResultAlert, o ícone fora do Alert e o aviso de erro e de atenção", () => {
    for (const text of [
      `<ResultAlert tone="success">Feito.</ResultAlert>`,
      `<p><CircleCheckIcon aria-hidden="true" />Feito.</p>`,
      `<Alert variant="destructive"><CircleAlertIcon aria-hidden="true" /><AlertDescription>x</AlertDescription></Alert>`,
      `<Alert variant="warning"><TriangleAlertIcon aria-hidden="true" /><AlertDescription>x</AlertDescription></Alert>`,
      "<Alert><AlertDescription>Informa.</AlertDescription></Alert>",
    ]) {
      expect(successProblems(entry(text))).toEqual([]);
    }
  });

  it("aceita as duas peças e só elas", () => {
    for (const file of HOME_OF_THE_PIECE) {
      expect(successProblems(entry(byVariant, file))).toEqual([]);
      expect(successProblems(entry(byIcon, file))).toEqual([]);
    }
    expect(
      successProblems(entry(byVariant, "src/ui/ui-gallery.tsx"))
    ).toHaveLength(1);
  });

  it("reprova o Alert renomeado na importação e o importado como namespace", () => {
    for (const text of [
      `import { Alert as Notice, AlertDescription } from "@/ui/alert";`,
      `import * as A from "@/ui/alert";`,
    ]) {
      expect(successProblems(entry(text))).toHaveLength(1);
    }
    expect(
      successProblems(
        entry(`import { Alert, AlertDescription } from "@/ui/alert";`)
      )
    ).toEqual([]);
    expect(
      successProblems(entry(`// import { Alert as Notice } from "@/ui/alert";`))
    ).toEqual([]);
  });

  it("lê o success em comparação dentro do variant como aviso de sucesso", () => {
    expect(
      handWrittenSuccess(
        `<Alert variant={s === "success" ? "default" : "destructive"}>x</Alert>`
      ).variant
    ).toBe(1);
  });

  it("não lê os arquivos de teste", () => {
    expect(TEST_FILE.test("a.test.tsx")).toBe(true);
    expect(TEST_FILE.test("a.tsx")).toBe(false);
  });
});
