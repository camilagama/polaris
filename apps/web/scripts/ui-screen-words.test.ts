import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md, "Palavras da tela" and "Texto curto": the screen says "conexão", never "internet" or "offline"; "servidor",
 * "operação" (it is "alteração"), "liquidação" and "alvo" never appear; and a long dash between spaces never splits
 * screen text. CONTEXT.md: the screen says "loja", never "organização". The scan reads every `.ts` and `.tsx` of `src/`
 * (tests, `.d.ts`, `ui-gallery/`, `offline-poc/`, `server/`, `__golden__/` and `ui/bklit/`, which is third-party recipe, excluded) with a
 * small lexer that knows comments, quoted strings, template literals, regular expressions and JSX, and keeps only what the
 * lojista can read: JSX text, a string or template that reads as a sentence (it has a space, or it is one capitalized
 * word) and a JSX attribute that is not a class (`className`, `classNames`, `*ClassName`, `data-*`). The arguments of
 * `cn(`, `cva(`, `clsx(`, `tv(` and `twMerge(` are class names and are not read either. A path of an `import`, an id, a
 * key or a CSS class has no space and no capital, so it is not read; comments are dropped by the lexer. An `Error` or a
 * log message with one of the words is a sentence too: write it with another word, or list it.
 *
 * Rule A fails a whole word (any case, accents kept) among `internet`, `offline`, `servidor`, `operação`, `operações`,
 * `liquidação`, `liquidações`, `organização`, `organizações`, `alvo`, `alvos`, or the phrase `perfil de pagamento` (also
 * `perfis de pagamento`, any spacing or line break between the words; DESIGN.md: the screen says "forma de receber"; the
 * name stays in code, comments and business rules, which the scan does not read). Rule B fails ` — ` and ` – ` (a long or a
 * medium dash between spaces, also as `&mdash;` or `{" — "}`); a lone "—" used as an empty value does not split text.
 *
 * What the scan does NOT see: text assembled at run time from pieces (`"Inter" + "net"`), the e-mails written in
 * `server/`, the text of the `.md` files of `legal/content/`, a spelling variation ("Internét"), a lowercase single word
 * written as a plain string or as the value of an attribute (`aria-label="offline"`: it is read as a key, not as a
 * sentence) and a screen text that arrives from the server. The lexer can also lose sync without reaching the end of the file, when a stray
 * apostrophe (the `'` of a regular expression the lexer takes for a division, as in `if (a) /'/.test(b)`) pairs with another one
 * further down: the code between them is read as text, and the screen text there is skipped. Two cheap checks mark the file
 * as lost (`lostSync`, which fails the run on the tree): a quoted `'` or `"` string that crosses a line break, and a closing
 * tag with another name than its element. A desync that stays inside one line, or that closes an element of the same name,
 * is not caught; `src/` has no case of it. "ciclo" is not in the rule: DESIGN.md bans it only as the
 * name of a field ("Cobrança, nunca Ciclo"), and whether it may stay in a sentence is an open design question.
 *
 * `EXCECOES` is the closed list of what stays until a text decision, with file, word, count and reason. It only
 * shrinks: an entry whose use is gone, whose count differs, without a reason, out of order or of a file that no longer
 * exists fails.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const MIN_FILES_SEEN = 150;
const interp = (inner: string) => ["$", "{", inner, "}"].join("");
const EXPRESSION = interp("x");

type Word =
  | "alvo"
  | "internet"
  | "liquidação"
  | "offline"
  | "operação"
  | "organização"
  | "perfil de pagamento"
  | "servidor"
  | "travessão";

interface Exception {
  count: number;
  file: string;
  reason: string;
  word: Word;
}

export const EXCECOES: readonly Exception[] = [
  {
    count: 2,
    file: "src/main.tsx",
    reason:
      "rota do laboratório de desenvolvimento (offline-poc), que o lojista nunca abre",
    word: "offline",
  },
  {
    count: 1,
    file: "src/offline/runtime/devices-model.ts",
    reason: 'nome próprio do navegador "Samsung Internet"',
    word: "internet",
  },
  {
    count: 2,
    file: "src/offline/runtime/sync-status.tsx",
    reason:
      'o chip "Offline" e "Offline · N" é o texto decidido no DESIGN.md (chip de envio)',
    word: "offline",
  },
  {
    count: 1,
    file: "src/organization/closure-model.ts",
    reason:
      'espelha a frase dos Termos de uso ("abra-os com internet") e o teste legal-state-phrases; sai quando houver versão nova dos Termos',
    word: "internet",
  },
  {
    count: 1,
    file: "src/sales/sale-form-model.ts",
    reason:
      'lê o texto antigo guardado na venda com travessão e o reescreve com "·" (displayItemLabel)',
    word: "travessão",
  },
];

interface Piece {
  at: number;
  kind: "attribute" | "jsx" | "string" | "template";
  text: string;
}

interface Finding {
  file: string;
  line: number;
  word: Word;
}

const PLACEHOLDER = "\u0001";
const WORD_CHAR = String.raw`[\p{L}\p{N}_]`;
const BANNED = new RegExp(
  `(?<!${WORD_CHAR})(internet|offline|servidor|opera[çc](?:[ãa]o|[õo]es)|liquida[çc](?:[ãa]o|[õo]es)|organiza[çc](?:[ãa]o|[õo]es)|alvos?|perf(?:il|is)\\s+de\\s+pagamento)(?!${WORD_CHAR})`,
  "giu"
);
const DASH_BETWEEN_SPACES = /\s[—–]\s|&[mn]dash;|&#(?:x20(?:13|14)|821[12]);/i;
const CAPITALIZED_WORD = /^\p{Lu}\p{L}*[.!]?$/u;
const LETTER = /\p{L}/u;
const IDENTIFIER_START = /[\p{L}_$]/u;
const IDENTIFIER_PART = /[\p{L}\p{N}_$]/u;
const JSX_NAME_PART = /[\w.:$\p{L}-]/u;
const SPACE = /\s/;
const DIGIT = /\d/;
const LONE_DASH = /^\s*[—–]\s*$/;
const ASCII_LETTER = /^[A-Za-z]$/;
const HEX_ESCAPE = /^u\{([0-9a-fA-F]+)\}|^u([0-9a-fA-F]{4})|^x([0-9a-fA-F]{2})/;
const GENERIC_OPEN = /^<[A-Za-z_$][\w$]*(?:\s*,|\s+extends\s)/;
const GENERIC_TYPE_HEAD = /^<[A-Za-z_$][\w$]*>\s*\(/;
const GENERIC_TYPE_TAIL = /^\s*(?:=>|:)/;
const MAX_CODE_POINT = 0x10_ff_ff;
const MUTED_ATTRIBUTE = /^(?:className|classNames|class|data-.*|.*ClassName)$/;
const MUTED_CALLS = new Set(["cn", "cva", "clsx", "tv", "twMerge"]);
const VALUE_KEYWORDS = new Set([
  "await",
  "case",
  "default",
  "delete",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);

export const EXCLUDED_DIRS: readonly string[] = [
  "__golden__",
  "offline-poc",
  "server",
  "ui-gallery",
  "ui/bklit",
];
const SOURCE_FILE = /\.tsx?$/;
const NOT_SOURCE = /\.(?:test|spec|d)\.tsx?$/;

/** The word the rule files a banned match under, whatever its plural or spelling. */
function wordOf(match: string): Word {
  const lower = match.toLowerCase();
  if (lower.startsWith("opera")) {
    return "operação";
  }
  if (lower.startsWith("liquida")) {
    return "liquidação";
  }
  if (lower.startsWith("organiza")) {
    return "organização";
  }
  if (lower.startsWith("perf")) {
    return "perfil de pagamento";
  }
  return lower.startsWith("alvo") ? "alvo" : (lower as Word);
}

/**
 * A lexer for a `.ts` or `.tsx` file that returns the pieces of text a screen can show. It follows the code (comments,
 * quotes, template literals, regular expressions, braces) and the JSX (tags, attributes, children), and keeps the
 * pieces of code out of reach: a `<` after a value is a comparison or a generic, never a tag.
 */
class Lexer {
  readonly pieces: Piece[] = [];
  pos = 0;
  broken = false;
  private valueBefore = false;
  private muted = 0;

  private readonly source: string;
  private readonly jsx: boolean;

  constructor(source: string, jsx: boolean) {
    this.source = source;
    this.jsx = jsx;
  }

  scan(): Piece[] {
    this.code("");
    return this.pieces;
  }

  private peek(offset = 0): string {
    return this.source.charAt(this.pos + offset);
  }

  private done(): boolean {
    return this.pos >= this.source.length;
  }

  private skipSpaces(): void {
    while (!this.done() && SPACE.test(this.peek())) {
      this.pos += 1;
    }
  }

  private skipComment(): boolean {
    if (this.peek() !== "/") {
      return false;
    }
    if (this.peek(1) === "/") {
      const end = this.source.indexOf("\n", this.pos);
      this.pos = end === -1 ? this.source.length : end;
      return true;
    }
    if (this.peek(1) === "*") {
      const end = this.source.indexOf("*/", this.pos + 2);
      this.pos = end === -1 ? this.source.length : end + 2;
      return true;
    }
    return false;
  }

  private emit(at: number, kind: Piece["kind"], text: string): void {
    if (this.muted === 0) {
      this.pieces.push({ at, kind, text });
    }
  }

  private quoted(kind: "attribute" | "string"): void {
    const at = this.pos;
    const quote = this.peek();
    this.pos += 1;
    let text = "";
    while (!this.done() && this.peek() !== quote) {
      if (kind === "string" && this.peek() === "\\") {
        text += this.escape();
      } else if (kind === "string" && this.peek() === "\n") {
        this.broken = true;
        text += this.peek();
        this.pos += 1;
      } else {
        text += this.peek();
        this.pos += 1;
      }
    }
    this.broken ||= this.done();
    this.pos += 1;
    this.emit(at, kind, text);
  }

  private escape(): string {
    const next = this.peek(1);
    const hex = HEX_ESCAPE.exec(this.source.slice(this.pos + 1, this.pos + 12));
    if (hex) {
      this.pos += 1 + hex[0].length;
      const code = Number.parseInt(hex[1] ?? hex[2] ?? hex[3] ?? "0", 16);
      return code > MAX_CODE_POINT ? "" : String.fromCodePoint(code);
    }
    this.pos += 2;
    return next === "n" || next === "t" ? " " : next;
  }

  private template(): void {
    const at = this.pos;
    this.pos += 1;
    let text = "";
    while (!this.done() && this.peek() !== "`") {
      if (this.peek() === "\\") {
        text += this.escape();
      } else if (this.peek() === "$" && this.peek(1) === "{") {
        this.pos += 2;
        text += PLACEHOLDER;
        this.code("}");
      } else {
        text += this.peek();
        this.pos += 1;
      }
    }
    this.broken ||= this.done();
    this.pos += 1;
    this.emit(at, "template", text);
  }

  private regularExpression(): void {
    this.pos += 1;
    let inClass = false;
    while (!this.done()) {
      const char = this.peek();
      if (char === "\\") {
        this.pos += 2;
        continue;
      }
      this.pos += 1;
      if (char === "[") {
        inClass = true;
      } else if (char === "]") {
        inClass = false;
      } else if (char === "/" && !inClass) {
        break;
      }
    }
    while (IDENTIFIER_PART.test(this.peek())) {
      this.pos += 1;
    }
  }

  private startsElement(): boolean {
    const next = this.peek(1);
    if (!this.jsx) {
      return false;
    }
    if (next === ">") {
      return true;
    }
    return ASCII_LETTER.test(next) && !this.startsGenericType();
  }

  /** `<T,>(`, `<K extends X>(` and the type `<T>(x: T) => T`: a generic list, not a tag. */
  private startsGenericType(): boolean {
    const ahead = this.source.slice(this.pos, this.pos + 400);
    if (GENERIC_OPEN.test(ahead)) {
      return true;
    }
    const head = GENERIC_TYPE_HEAD.exec(ahead);
    if (!head) {
      return false;
    }
    let depth = 0;
    for (let index = head[0].length - 1; index < ahead.length; index += 1) {
      depth += ahead.charAt(index) === "(" ? 1 : 0;
      depth -= ahead.charAt(index) === ")" ? 1 : 0;
      if (depth === 0) {
        return GENERIC_TYPE_TAIL.test(ahead.slice(index + 1));
      }
    }
    return false;
  }

  /** Code until the `stop` bracket that closes what was opened before the call, or to the end when `stop` is empty. */
  code(stop: "" | ")" | "}"): void {
    let depth = 0;
    this.valueBefore = false;
    while (!this.done()) {
      if (this.skipComment()) {
        continue;
      }
      const char = this.peek();
      if (SPACE.test(char)) {
        this.pos += 1;
      } else if (stop !== "" && char === stop && depth === 0) {
        this.pos += 1;
        this.valueBefore = true;
        return;
      } else {
        depth = this.token(char, depth, stop);
      }
    }
  }

  private token(char: string, depth: number, stop: "" | ")" | "}"): number {
    if (char === "{" || char === "}" || char === "(" || char === ")") {
      this.pos += 1;
      this.valueBefore = char === ")";
      const [open, close] = stop === ")" ? ["(", ")"] : ["{", "}"];
      if (char === open) {
        return depth + 1;
      }
      return char === close ? Math.max(0, depth - 1) : depth;
    }
    if (char === '"' || char === "'") {
      this.quoted("string");
      this.valueBefore = true;
    } else if (char === "`") {
      this.template();
      this.valueBefore = true;
    } else if (char === "<" && !this.valueBefore && this.startsElement()) {
      this.element();
      this.valueBefore = true;
    } else if (char === "/" && !this.valueBefore) {
      this.regularExpression();
      this.valueBefore = true;
    } else if (IDENTIFIER_START.test(char) || DIGIT.test(char)) {
      this.word();
    } else {
      this.valueBefore = char === ")" || char === "]";
      this.pos += 1;
    }
    return depth;
  }

  private word(): void {
    const start = this.pos;
    while (IDENTIFIER_PART.test(this.peek())) {
      this.pos += 1;
    }
    const name = this.source.slice(start, this.pos);
    if (MUTED_CALLS.has(name) && this.peek() === "(") {
      this.pos += 1;
      this.muted += 1;
      this.code(")");
      this.muted -= 1;
      this.valueBefore = true;
      return;
    }
    const member = this.source.charAt(start - 1) === ".";
    this.valueBefore = member || !VALUE_KEYWORDS.has(name);
  }

  /** From the `<` of an opening tag to the end of the element, children included. */
  private element(): void {
    this.pos += 1;
    const nameAt = this.pos;
    while (JSX_NAME_PART.test(this.peek())) {
      this.pos += 1;
    }
    const name = this.source.slice(nameAt, this.pos);
    while (!this.done()) {
      this.skipSpaces();
      if (this.skipComment()) {
        continue;
      }
      const char = this.peek();
      if (char === "/" && this.peek(1) === ">") {
        this.pos += 2;
        return;
      }
      if (char === ">") {
        this.pos += 1;
        this.children(name);
        return;
      }
      this.attribute(char);
    }
    this.broken = true;
  }

  private attribute(char: string): void {
    if (char === "{") {
      this.pos += 1;
      this.code("}");
    } else if (IDENTIFIER_START.test(char)) {
      this.namedAttribute();
    } else {
      this.pos += 1;
    }
  }

  private namedAttribute(): void {
    const start = this.pos;
    while (JSX_NAME_PART.test(this.peek())) {
      this.pos += 1;
    }
    const name = this.source.slice(start, this.pos);
    this.skipSpaces();
    if (this.peek() !== "=") {
      return;
    }
    this.pos += 1;
    this.skipSpaces();
    const muted = MUTED_ATTRIBUTE.test(name);
    this.muted += muted ? 1 : 0;
    const char = this.peek();
    if (char === '"' || char === "'") {
      this.quoted("attribute");
    } else if (char === "{") {
      this.pos += 1;
      this.code("}");
    } else if (char === "<") {
      this.element();
    }
    this.muted -= muted ? 1 : 0;
  }

  /** The children of an element: text pieces are kept to the end, so a lone dash as the only child (an empty value, with no tag or expression beside it) is known. */
  private children(name: string): void {
    const texts: { at: number; text: string }[] = [];
    let from = this.pos;
    const flush = () => {
      texts.push({ at: from, text: this.source.slice(from, this.pos) });
    };
    const close = () => {
      const lone = texts.length === 1;
      for (const { at, text } of texts) {
        if (!(lone && LONE_DASH.test(text))) {
          this.emit(at, "jsx", text);
        }
      }
    };
    while (!this.done()) {
      const char = this.peek();
      if (char === "<") {
        flush();
        if (this.peek(1) === "/") {
          const end = this.source.indexOf(">", this.pos);
          const closing = this.source
            .slice(this.pos + 2, end === -1 ? this.source.length : end)
            .trim();
          this.broken ||= closing !== name;
          this.pos = end === -1 ? this.source.length : end + 1;
          close();
          return;
        }
        this.element();
        from = this.pos;
      } else if (char === "{") {
        flush();
        this.pos += 1;
        this.code("}");
        from = this.pos;
      } else {
        this.pos += 1;
      }
    }
    this.broken = true;
    flush();
    close();
  }
}

/** Whether a string or template reads as a sentence for the lojista, not as an id, a path or a key. */
function readsAsSentence(piece: Piece): boolean {
  if (piece.kind === "jsx") {
    return LETTER.test(piece.text) || DASH_BETWEEN_SPACES.test(piece.text);
  }
  const text = piece.text.replaceAll(PLACEHOLDER, "");
  return (
    SPACE.test(text) ||
    CAPITALIZED_WORD.test(text) ||
    DASH_BETWEEN_SPACES.test(piece.text)
  );
}

const lineOf = (source: string, at: number) =>
  source.slice(0, at).split("\n").length;

/** The banned words and long dashes of the screen text of one file's source. */
export function findingsOf(source: string, file: string): Finding[] {
  return new Lexer(source, file.endsWith(".tsx"))
    .scan()
    .filter(readsAsSentence)
    .flatMap((piece) => {
      const text = piece.text.replaceAll(PLACEHOLDER, " ");
      const words = [...text.matchAll(BANNED)].map((match) =>
        wordOf(match[1] ?? "")
      );
      const dash = DASH_BETWEEN_SPACES.test(piece.text)
        ? ["travessão" as const]
        : [];
      const line = lineOf(source, piece.at);
      return [...words, ...dash].map((word) => ({ file, line, word }));
    });
}

/** Whether a path relative to `apps/web` is production source that the rule reads. */
export function inScreenScope(path: string): boolean {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return (
    SOURCE_FILE.test(name) &&
    !NOT_SOURCE.test(name) &&
    !EXCLUDED_DIRS.some((dir) => `/${path}`.includes(`/${dir}/`))
  );
}

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? allFiles(path) : [path];
  });
}

/**
 * Whether the lexer lost sync: it ran out of file inside a string, a template or a JSX element, a quoted string crossed a
 * line break (no string of `src/` does; a stray apostrophe that pairs with one further down would otherwise read the code
 * between them as text and skip what comes after), or a closing tag has another name than the element it closes.
 */
export function lostSync(source: string, file: string): boolean {
  const lexer = new Lexer(source, file.endsWith(".tsx"));
  lexer.scan();
  return lexer.broken;
}

const sources = allFiles(SRC)
  .map((path) => relative(web, path).replaceAll("\\", "/"))
  .filter(inScreenScope)
  .map((file) => ({ file, text: readFileSync(join(web, file), "utf8") }))
  .sort((a, b) => a.file.localeCompare(b.file));

const message = (finding: Finding) =>
  `${finding.file}:${finding.line}: "${finding.word}" (DESIGN.md, Palavras da tela)`;

const sameUse = (entry: Exception, finding: Finding) =>
  entry.file === finding.file && entry.word === finding.word;

/** What is wrong between the rule, the closed list and the files. */
export function wordProblems(
  exceptions: readonly Exception[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const found = entries.flatMap((entry) => findingsOf(entry.text, entry.file));
  const keys = exceptions.map((entry) => `${entry.file}\0${entry.word}`);
  const files = new Set(entries.map((entry) => entry.file));
  return [
    ...found
      .filter((finding) => !exceptions.some((entry) => sameUse(entry, finding)))
      .map(message),
    ...exceptions.flatMap((entry) => {
      if (!files.has(entry.file)) {
        return [
          `${entry.file}: o arquivo da exceção não existe mais; tire da lista`,
        ];
      }
      const count = found.filter((finding) => sameUse(entry, finding)).length;
      if (count === 0) {
        return [
          `${entry.file}: a exceção "${entry.word}" já está limpa; tire da lista`,
        ];
      }
      return count === entry.count
        ? []
        : [
            `${entry.file}: a exceção "${entry.word}" diz ${entry.count} e o arquivo tem ${count}; ajuste`,
          ];
    }),
    ...exceptions
      .filter((entry) => entry.reason.trim() === "")
      .map(
        (entry) => `${entry.file}: a exceção "${entry.word}" está sem motivo`
      ),
    ...(keys.every((key, index) => index === 0 || (keys[index - 1] ?? "") < key)
      ? []
      : ["EXCECOES fora de ordem ou com repetição"]),
  ];
}

describe("palavras da tela e travessão (DESIGN.md)", () => {
  it("nenhum texto de tela de src/ traz palavra proibida ou travessão fora da lista, e a lista é exata", () => {
    expect(wordProblems(EXCECOES, sources)).toEqual([]);
  });

  it("lê a árvore: mais de 150 arquivos, com a casca e o modelo da venda", () => {
    const files = sources.map((entry) => entry.file);
    expect(files.length).toBeGreaterThan(MIN_FILES_SEEN);
    expect(files).toContain("src/app-shell/app-shell.tsx");
    expect(files).toContain("src/sales/sale-form-model.ts");
  });
});

describe("o que a trava lê", () => {
  const fresh = "src/x/new.tsx";
  const run = (text: string, exceptions: readonly Exception[] = []) =>
    wordProblems(exceptions, [{ file: fresh, text }]);
  const lit = (text: string) => `export const T = ${JSON.stringify(text)};`;

  it.each([
    ["internet", "Sem internet agora."],
    ["offline", "Você está offline."],
    ["servidor", "O servidor não respondeu."],
    ["operação", "Esta operação falhou."],
    ["operação", "Tente de novo as operações."],
    ["liquidação", "A liquidação saiu."],
    ["liquidação", "Duas liquidações hoje."],
    ["organização", "Escolha a organização."],
    ["organização", "Escolha as organizações."],
    ["alvo", "Defina o alvo do mês."],
    ["alvo", "Defina os alvos do mês."],
    ["operação", "Esta OPERAÇÃO falhou."],
    ["operação", "Esta operacao falhou."],
    ["perfil de pagamento", "Escolha o perfil de pagamento."],
    ["perfil de pagamento", "Perfil de pagamento"],
    ["perfil de pagamento", "Sem PERFIL  DE PAGAMENTO."],
    ["perfil de pagamento", "Cadastre os perfis de pagamento."],
  ] as const)("a palavra %s num literal reprova: %s", (word, text) => {
    const problems = run(lit(text));
    expect(problems).toEqual([
      `${fresh}:1: "${word}" (DESIGN.md, Palavras da tela)`,
    ]);
  });

  it("a palavra sozinha e capitalizada num literal (um chip) também reprova", () => {
    expect(run(lit("Offline"))).toHaveLength(1);
  });

  it("palavra em template, em texto JSX, em atributo e escrita por escape reprova", () => {
    expect(run(`const a = \`Sem ${EXPRESSION} internet\`;`)).toHaveLength(1);
    expect(run("const a = <p>Sem internet</p>;")).toHaveLength(1);
    expect(run('const a = <input placeholder="Sem internet" />;')).toHaveLength(
      1
    );
    expect(run('const a = "Sem intern\\u0065t";')).toHaveLength(1);
    expect(run("const a = <p>\n  Sem\n  internet\n</p>;")).toHaveLength(1);
    expect(run("const a = <p>{count} operações</p>;")).toHaveLength(1);
  });

  it("a frase perfil de pagamento reprova em JSX, em atributo e quebrada em linhas; forma de receber e perfil sozinho passam", () => {
    const at = `${fresh}:1: "perfil de pagamento" (DESIGN.md, Palavras da tela)`;
    expect(run("const a = <p>Perfil de pagamento</p>;")).toEqual([at]);
    expect(
      run('const a = <input aria-label="Perfil de pagamento" />;')
    ).toEqual([at]);
    expect(run("const a = <p>\n  Perfil de\n  pagamento\n</p>;")).toHaveLength(
      1
    );
    expect(run(lit("Forma de receber"))).toEqual([]);
    expect(run(lit("Perfil da loja e pagamento"))).toEqual([]);
    expect(run("const perfilDePagamento = 1; // perfil de pagamento")).toEqual(
      []
    );
  });

  it("a palavra dentro de outra palavra não reprova", () => {
    expect(run(lit("Salvou o alvoroço"))).toEqual([]);
    expect(run(lit("Servidores do hospital"))).toEqual([]);
    expect(run(lit("Reoperação"))).toEqual([]);
  });

  it("a mesma palavra em comentário, em caminho de import, em id e em classe não reprova", () => {
    expect(run("// sem internet aqui\nconst a = 1;")).toEqual([]);
    expect(run("/* o servidor offline */ const a = 1;")).toEqual([]);
    expect(run("const a = <p>{/* o servidor offline */}</p>;")).toEqual([]);
    expect(
      run(
        'import { x } from "../offline/runtime/x";\nconst y = await import("../offline/runtime/y");'
      )
    ).toEqual([]);
    expect(run(lit("product-import-offline"))).toEqual([]);
    expect(run(lit("offline"))).toEqual([]);
    expect(
      run('const a = <div id="offline-banner" data-testid="offline" />;')
    ).toEqual([]);
    expect(run('const a = <p className="offline:hidden servidor" />;')).toEqual(
      []
    );
    expect(run('const a = <p data-state="sem internet" />;')).toEqual([]);
  });

  it("um identificador com a palavra não reprova", () => {
    expect(run("const offline = isOffline && servidor.operacao;")).toEqual([]);
    expect(run("const a = x < offline && y > servidor;")).toEqual([]);
    expect(run('const a = <p $x="a" ção="b">Sem internet</p>;')).toHaveLength(
      1
    );
  });

  it("um genérico, uma comparação e uma expressão regular não viram JSX nem escondem o texto", () => {
    const source = [
      "const a = new Map<string, number>();",
      "const ok = a.size < 3 && /[<>']+/.test(x);",
      'const b = useState<"a" | "b">("a");',
      'const t = "Sem internet";',
    ].join("\n");
    expect(run(source)).toEqual([
      `${fresh}:4: "internet" (DESIGN.md, Palavras da tela)`,
    ]);
  });

  it('o travessão entre espaços reprova em literal, em JSX e em {" — "}; o "—" sozinho passa', () => {
    expect(run(lit("Estoque — Camisa"))).toEqual([
      `${fresh}:1: "travessão" (DESIGN.md, Palavras da tela)`,
    ]);
    expect(run(lit("Estoque – Camisa"))).toHaveLength(1);
    expect(run("const a = <p>Estoque — Camisa</p>;")).toHaveLength(1);
    expect(run("const a = <p>Estoque &mdash; Camisa</p>;")).toHaveLength(1);
    expect(run('const a = <p>{x}{" — "}{y}</p>;')).toHaveLength(1);
    expect(run('const a = <p>{x}{" – "}{y}</p>;')).toHaveLength(1);
    expect(
      run("const a = <b>x</b>;\nconst c = <p><b>x</b> — <i>y</i></p>;")
    ).toHaveLength(1);
    expect(run(lit("—"))).toEqual([]);
    expect(run('const EMPTY_VALUE = "—";')).toEqual([]);
    expect(run("const a = <span>\n  —\n</span>;")).toEqual([]);
    expect(run(lit("R$ —"))).toEqual([]);
    expect(run(lit("Faixa 10–20"))).toEqual([]);
  });

  it.each([
    "&mdash;",
    "&ndash;",
    "&#x2013;",
    "&#x2014;",
    "&#8211;",
    "&#8212;",
    "&#X2014;",
  ])("o travessão como entidade %s reprova em JSX", (entity) => {
    expect(run(`const a = <p>Estoque ${entity} Camisa</p>;`)).toEqual([
      `${fresh}:1: "travessão" (DESIGN.md, Palavras da tela)`,
    ]);
  });

  it("a entidade de outro caractere não reprova", () => {
    for (const entity of [
      "&#8213;",
      "&#x2015;",
      "&#821;",
      "&hellip;",
      "&amp;",
    ]) {
      expect(run(`const a = <p>Estoque ${entity} Camisa</p>;`)).toEqual([]);
    }
  });

  const listed: Exception = {
    count: 1,
    file: fresh,
    reason: "decisão pendente",
    word: "internet",
  };
  const withWord = lit("Sem internet agora.");

  it("a exceção listada deixa o uso passar", () => {
    expect(run(withWord, [listed])).toEqual([]);
  });

  it("a exceção que já não acha o uso reprova com tire da lista", () => {
    const problems = run(lit("Sem conexão agora."), [listed]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("tire da lista");
  });

  it("a exceção de outra palavra ou de outro arquivo não cobre o uso", () => {
    expect(run(withWord, [{ ...listed, word: "offline" }])).toHaveLength(2);
    expect(
      run(withWord, [{ ...listed, file: "src/y/other.tsx" }])
    ).toHaveLength(2);
  });

  it("a contagem diferente, a falta de motivo e a falta de ordem reprovam", () => {
    expect(run(withWord, [{ ...listed, count: 2 }])).toHaveLength(1);
    expect(run(`${withWord}\n${withWord}`, [listed])).toHaveLength(1);
    expect(run(withWord, [{ ...listed, reason: "  " }])).toHaveLength(1);
    const both = `${withWord}\nexport const U = "Sem offline agora.";`;
    const second: Exception = { ...listed, word: "offline" };
    expect(run(both, [listed, second])).toEqual([]);
    expect(run(both, [second, listed])).toEqual([
      "EXCECOES fora de ordem ou com repetição",
    ]);
    expect(run(withWord, [listed, listed])).toContain(
      "EXCECOES fora de ordem ou com repetição"
    );
  });

  it("o arquivo da exceção que deixou de existir reprova", () => {
    const problems = wordProblems(
      [{ ...listed, file: "src/gone.tsx" }],
      [{ file: fresh, text: "const a = 1;" }]
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("não existe mais");
  });
});

describe("o leitor segue o arquivo até o fim", () => {
  const fresh = "src/x/new.tsx";
  const run = (text: string) => wordProblems([], [{ file: fresh, text }]);
  const later = 'const t = "Sem internet agora";';
  const found = `${fresh}:2: "internet" (DESIGN.md, Palavras da tela)`;

  it.each([
    ["genérico de seta com vírgula", "const f = <T,>(x: T) => x;"],
    ["genérico de seta com extends", "const f = <K extends X>(a: K) => a;"],
    ["genérico de tipo", "type A = { page: <K extends X>(a: K) => K };"],
    [
      "genérico de tipo com <T>(",
      "type A = { session: <T>(task: () => Promise<T>) => Promise<T> };",
    ],
    ["Array.of com genérico", 'Array.of<string>("x");'],
    ["genérico depois de .default", "const a = x.default<Foo>(1);"],
    ["regex com < e aspas", "const r = /[<>'\"]+/g;"],
    ["aspas escapadas", 'const a = "Diga \\"x\\" aqui";'],
    [
      "template aninhado",
      `const a = \`a ${interp(`b ? \`c ${interp("d")}\` : ''`)}\`;`,
    ],
    ["JSX em ternário", "const a = ok ? <p>x</p> : <p>y</p>;"],
    ["JSX em seta", "const A = () => <p>x</p>;"],
    ["atributo com expressão", "const a = <input value={f(1, { a: 2 })} />;"],
    ["chamada de classe com chaves", 'const c = cn("a b", { c: ok });'],
  ] as const)("depois de %s o texto seguinte ainda é lido", (_, code) => {
    expect(run(`${code}\n${later}`)).toEqual([found]);
  });

  it("um texto entre parênteses depois de uma tag é texto de tela, não genérico", () => {
    expect(run("const a = <span>(Sem internet)</span>;")).toHaveLength(1);
  });

  it("num arquivo .ts não há JSX: a asserção de tipo <Foo>valor não abre tag", () => {
    const source = 'const a = <Foo>value;\nconst t = "Sem internet agora";';
    expect(findingsOf(source, "src/x/a.ts")).toEqual([
      { file: "src/x/a.ts", line: 2, word: "internet" },
    ]);
    expect(lostSync(source, "src/x/a.ts")).toBe(false);
  });

  it("texto de tela depois de um genérico de seta num arquivo .ts ou .tsx é lido", () => {
    expect(
      run("const f = <T,>(x: T) => x;\nconst A = () => <p>Sem internet</p>;")
    ).toEqual([found]);
  });

  it("o texto JSX solto no fim do arquivo, sem fechar, ainda é lido e marca o arquivo", () => {
    expect(run("const a = <p>Sem internet")).toHaveLength(1);
    expect(lostSync("const a = <p>Sem internet", fresh)).toBe(true);
    expect(lostSync('const a = "aberta', fresh)).toBe(true);
    expect(lostSync("const a = `aberta", fresh)).toBe(true);
    expect(lostSync("const a = <p>Sem conexão</p>;", fresh)).toBe(false);
  });

  it("a string que atravessa a linha marca o arquivo: o apóstrofo solto que casa com outro mais abaixo", () => {
    const stray = "if (a) /'/.test(b);\nconst c = 'x';\n";
    expect(lostSync(stray, fresh)).toBe(true);
    expect(lostSync("const a = 'um\ndois';", fresh)).toBe(true);
    expect(lostSync('const a = "um\ndois";', fresh)).toBe(true);
    expect(lostSync("const a = 'um\\\ndois';", fresh)).toBe(false);
    expect(lostSync("const a = `um\ndois`;", fresh)).toBe(false);
    expect(lostSync('const a = <p title="um\ndois">x</p>;', fresh)).toBe(false);
  });

  it("a tag de fechamento de outro nome marca o arquivo; fragmento e nome com ponto não", () => {
    expect(lostSync("const a = <p>x</div>;", fresh)).toBe(true);
    expect(lostSync("const a = <p><b>x</p>;", fresh)).toBe(true);
    expect(lostSync("const a = <><p>x</p></>;", fresh)).toBe(false);
    expect(lostSync("const a = <Foo.Bar>x</Foo.Bar>;", fresh)).toBe(false);
    expect(lostSync("const a = <p>x</p >;", fresh)).toBe(false);
  });

  it("palavra em template aninhado, em ternário, em seta, em atributo e com escape reprova", () => {
    expect(
      run(
        `const a = \`Olá ${interp(`ok ? \`sem ${interp("b")} internet\` : ''`)}\`;`
      )
    ).toHaveLength(1);
    expect(run("const a = ok ? <p>Sem internet</p> : <p>ok</p>;")).toHaveLength(
      1
    );
    expect(run("const A = () => <p>Sem internet</p>;")).toHaveLength(1);
    expect(
      run('const a = <input placeholder={ok ? "Sem internet" : "x"} />;')
    ).toHaveLength(1);
    expect(run('const a = "Diga \\"servidor\\" aqui";')).toHaveLength(1);
    expect(run('const a = "Sem intern\\u{65}t";')).toHaveLength(1);
  });

  it("JSX dentro de atributo ou de expressão, depois de outra expressão, é lido", () => {
    expect(
      run("const a = <A x={f(1)} y={<B>Sem internet</B>} />;")
    ).toHaveLength(1);
    expect(run("const a = <p>{x}{<b>Sem internet</b>}</p>;")).toHaveLength(1);
    expect(
      run("const a = <p>{x.map((i) => <b key={i}>Sem internet</b>)}</p>;")
    ).toHaveLength(1);
  });

  it("classe composta por cn, cva e atributo de classe não é lida; o texto depois dela é", () => {
    expect(run('const a = cn("a offline:b", ok && "servidor x");')).toEqual([]);
    expect(
      run(
        'const a = cva("flex data-[status=offline]:hidden", { variants: { v: { a: "servidor x" } } });'
      )
    ).toEqual([]);
    expect(
      run('const a = <X classNames={{ root: "a offline:b" }} />;')
    ).toEqual([]);
    expect(run('const a = <X rootClassName="a offline:b" />;')).toEqual([]);
    expect(run(`const a = cn("x y");\n${later}`)).toEqual([found]);
  });
});

describe("os arquivos que a varredura lê e os que exclui", () => {
  it("a lista de pastas excluídas é exatamente esta", () => {
    expect(EXCLUDED_DIRS).toEqual([
      "__golden__",
      "offline-poc",
      "server",
      "ui-gallery",
      "ui/bklit",
    ]);
  });

  it.each([
    "src/server/x.ts",
    "src/server/rpc/x.ts",
    "src/ui-gallery/a.tsx",
    "src/offline-poc/a.ts",
    "src/ui/bklit/charts/a.ts",
    "src/x/__golden__/a.ts",
    "src/sales/sale.test.tsx",
    "src/sales/sale.spec.ts",
    "src/vite-env.d.ts",
    "src/styles/index.css",
  ])("%s não é lido", (path) => {
    expect(inScreenScope(path)).toBe(false);
  });

  it.each([
    "src/sales/sale-form-model.ts",
    "src/app-shell/app-shell.tsx",
    "src/ui/money.tsx",
    "src/ui/bkli/a.ts",
    "src/serverless/a.ts",
  ])("%s é lido", (path) => {
    expect(inScreenScope(path)).toBe(true);
  });

  it("nenhum arquivo da varredura é teste nem de pasta excluída", () => {
    const files = sources.map((entry) => entry.file);
    expect(files.filter((file) => !inScreenScope(file))).toEqual([]);
    expect(files.some((file) => file.includes("/bklit/"))).toBe(false);
  });

  it("o leitor não perde a sincronia em nenhum arquivo da árvore", () => {
    expect(
      sources
        .filter((entry) => lostSync(entry.text, entry.file))
        .map((entry) => entry.file)
    ).toEqual([]);
  });

  it("o leitor acha texto de várias linhas e de template escritos nas telas, e não o travessão sozinho do dinheiro", () => {
    const at = (file: string) => {
      const entry = sources.find((candidate) => candidate.file === file);
      expect(entry).toBeDefined();
      return entry?.text ?? "";
    };
    const planted = [
      "export const Planted = () => (",
      "  <section>",
      "    <p>",
      "      A venda foi guardada mesmo assim; o servidor confere e pode",
      "      recusá-la.",
      "    </p>",
      "    <p>",
      "      Só viram vendas confirmadas quando o",
      "      servidor aceitar.",
      "    </p>",
      "    <p>{`Guardamos as vendas e o servidor confere",
      "      cada uma quando houver conexão.`}</p>",
      "  </section>",
      ");",
    ].join("\n");
    expect(findingsOf(planted, "x.tsx")).toEqual([
      { file: "x.tsx", line: 3, word: "servidor" },
      { file: "x.tsx", line: 7, word: "servidor" },
      { file: "x.tsx", line: 11, word: "servidor" },
    ]);
    expect(
      findingsOf(at("src/offline/runtime/sync-status.tsx"), "x.tsx")
    ).toHaveLength(2);
    expect(at("src/ui/money.tsx")).toContain("—");
    expect(findingsOf(at("src/ui/money.tsx"), "x.tsx")).toEqual([]);
  });
});
