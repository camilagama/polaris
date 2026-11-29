import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Um valor de `autoComplete` que nomeia dado pessoal diz ao navegador "este campo é você". Só vale onde quem digita é
 * a própria pessoa (entrada, pagador da assinatura, abertura da loja); no cadastro de um terceiro (cliente do lojista)
 * o navegador ofereceria os dados do dono. A varredura lê todo `.tsx` de `src/`, inclusive galeria, laboratório e
 * `server/` (só os `*.test.tsx` ficam de fora), e reprova esses valores fora de `OWN_DATA`: cada arquivo traz a conta
 * de usos e o motivo.
 * Entrada que já não acha o uso (ou com outra conta) reprova; a lista só encolhe.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface OwnData {
  readonly file: string;
  readonly uses: number;
  readonly why: string;
}

const OWN_DATA: readonly OwnData[] = [
  {
    file: "src/organization/organization-setup.tsx",
    uses: 1,
    why: "a loja do dono",
  },
  {
    file: "src/sign-in/confirm-email-page.tsx",
    uses: 1,
    why: "entrada",
  },
  {
    file: "src/sign-in/email-sign-in-form.tsx",
    uses: 1,
    why: "entrada",
  },
  {
    file: "src/sign-in/forgot-password-page.tsx",
    uses: 1,
    why: "entrada",
  },
  {
    file: "src/sign-in/sign-up-page.tsx",
    uses: 1,
    why: "entrada",
  },
  {
    file: "src/subscription/subscription-offer.tsx",
    uses: 2,
    why: "pagador: o dono",
  },
];

const NEUTRAL_TOKENS: ReadonlySet<string> = new Set([
  "current-password",
  "new-password",
  "off",
  "one-time-code",
]);

const HOLE = ["$", "{x}"].join("");

const WHITESPACE = /\s+/;

const ATTRIBUTE_START = /\bautoComplete(=|:)\s*/g;
const STRING_LITERAL = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
const TEMPLATE_HOLE = /\$\{[^}]*\}/g;
const OBJECT_VALUE_END = /[,}\n]/;

const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT_OR_STRING, (_match, quoted?: string) => quoted ?? "");

/** The text of the value that starts at `from`: a quoted literal, the balanced `{...}` of JSX, or the rest of an object entry. */
function valueText(source: string, from: number, jsx: boolean): string {
  const first = source[from] ?? "";
  if (jsx && first !== "{") {
    const quote = first;
    return source.slice(from, source.indexOf(quote, from + 1) + 1);
  }
  if (!jsx) {
    const rest = source.slice(from);
    const end = rest.search(OBJECT_VALUE_END);
    return end === -1 ? rest : rest.slice(0, end);
  }
  let depth = 0;
  for (let at = from; at < source.length; at += 1) {
    depth += source[at] === "{" ? 1 : 0;
    depth -= source[at] === "}" ? 1 : 0;
    if (depth === 0) {
      return source.slice(from, at + 1);
    }
  }
  return source.slice(from);
}

/**
 * The first value that is not neutral, for each `autoComplete` of the source (JSX attribute or object key). Every
 * literal inside the value counts, so a ternary cannot hide `"tel"`; a bare identifier carries no literal and is the
 * repass of a prop, which the call site is checked for.
 */
function personalUses(rawSource: string): string[] {
  const source = withoutComments(rawSource);
  const found: string[] = [];
  ATTRIBUTE_START.lastIndex = 0;
  for (
    let hit = ATTRIBUTE_START.exec(source);
    hit;
    hit = ATTRIBUTE_START.exec(source)
  ) {
    const text = valueText(source, hit.index + hit[0].length, hit[1] === "=");
    const personal = [...text.matchAll(STRING_LITERAL)]
      .flatMap((literal) =>
        (literal[1] ?? literal[2] ?? literal[3] ?? "")
          .replace(TEMPLATE_HOLE, " ")
          .toLowerCase()
          .split(WHITESPACE)
      )
      .find((token) => token !== "" && !NEUTRAL_TOKENS.has(token));
    if (personal !== undefined) {
      found.push(personal);
    }
  }
  return found;
}

const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;
const sourcesUnder = (dir: string): string[] =>
  readdirSync(join(web, dir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        return sourcesUnder(path);
      }
      return TSX.test(entry.name) && !TEST_TSX.test(entry.name) ? [path] : [];
    });

const isSorted = (names: readonly string[]) =>
  names.every(
    (name, index) =>
      index === 0 || (names[index - 1] ?? "").localeCompare(name, "en") < 0
  );

function problems(
  sources: ReadonlyMap<string, string>,
  allowed: readonly OwnData[]
): string[] {
  const out: string[] = [];
  if (!isSorted(allowed.map((entry) => entry.file))) {
    out.push("OWN_DATA não está em ordem alfabética, sem repetir arquivo.");
  }
  const exact = new Map(allowed.map((entry) => [entry.file, entry]));
  for (const entry of allowed) {
    if (entry.why.trim() === "") {
      out.push(`${entry.file}: a exceção precisa de um motivo (why).`);
    }
  }
  for (const [file, source] of sources) {
    const uses = personalUses(source);
    const entry = exact.get(file);
    if (entry === undefined && uses.length > 0) {
      out.push(
        `${file}: autoComplete="${uses[0]}" fora de OWN_DATA. Dado de terceiro (cliente, fornecedor, contato) usa autoComplete="off"; o valor de dado pessoal é só para quem digita os próprios dados.`
      );
    } else if (entry !== undefined && uses.length !== entry.uses) {
      out.push(
        `${file}: ${uses.length} autoComplete de dado pessoal, esperado ${entry.uses}. Tire a entrada de OWN_DATA se o arquivo já não tem o atributo, ou acerte a conta.`
      );
    }
  }
  for (const entry of allowed) {
    if (!sources.has(entry.file)) {
      out.push(`${entry.file}: está em OWN_DATA mas o arquivo não existe.`);
    }
  }
  return out;
}

describe("autoComplete de dado pessoal só onde a pessoa digita os próprios dados", () => {
  it("nenhum .tsx de src/ usa o valor fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    const total = [...sources.values()].reduce(
      (sum, source) => sum + personalUses(source).length,
      0
    );
    expect(total).toBeGreaterThanOrEqual(7);
    expect(problems(sources, OWN_DATA)).toEqual([]);
  });

  it("controle plantado: o cadastro de cliente com autoComplete de dado pessoal reprova e nomeia o arquivo", () => {
    const file = "src/customers/customer-form.tsx";
    for (const value of [
      "tel",
      "email",
      "name",
      "given-name",
      "postal-code",
      "address-level2",
      "bday",
    ]) {
      expect(
        problems(
          new Map([[file, `<input autoComplete="${value}" id="a" />`]]),
          []
        )
      ).toEqual([
        `${file}: autoComplete="${value}" fora de OWN_DATA. Dado de terceiro (cliente, fornecedor, contato) usa autoComplete="off"; o valor de dado pessoal é só para quem digita os próprios dados.`,
      ]);
    }
    for (const spelled of [
      `autoComplete={ok ? "off" : "tel"}`,
      `autoComplete={\`tel${HOLE}\`}`,
      `autoComplete={"tel"}`,
      `autoComplete={'tel'}`,
      "autoComplete={`tel`}",
      `autoComplete="shipping tel"`,
      `autoComplete='TEL'`,
    ]) {
      expect(
        problems(new Map([[file, `<input ${spelled} />`]]), [])
      ).toHaveLength(1);
    }
  });

  it("controle plantado: a chave autoComplete de um objeto também é lida", () => {
    const file = "src/customers/customer-form.tsx";
    expect(
      problems(
        new Map([[file, `<input {...{ autoComplete: "email", id: "a" }} />`]]),
        []
      )
    ).toHaveLength(1);
    expect(
      problems(
        new Map([[file, `const f = { autoComplete: "off", id: "a" };`]]),
        []
      )
    ).toEqual([]);
  });

  it('controle plantado: autoComplete="off", o valor em comentário e a prop repassada passam', () => {
    const file = "src/customers/customer-form.tsx";
    for (const ok of [
      `<input autoComplete="off" />`,
      `<input autoComplete="current-password" />`,
      "<input autoComplete={autoComplete} />",
      `// <input autoComplete="tel" />\n/* autoComplete="email" */\nconst a = 1;`,
    ]) {
      expect(problems(new Map([[file, ok]]), [])).toEqual([]);
    }
  });

  it("controle plantado: a lista só aceita a conta exata, arquivo que existe e motivo", () => {
    const allowed: OwnData[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    const own = `<input autoComplete="email" />`;
    expect(problems(new Map([["src/a/a.tsx", own]]), allowed)).toEqual([]);
    expect(
      problems(new Map([["src/a/a.tsx", `${own}${own}`]]), allowed)
    ).toEqual([
      "src/a/a.tsx: 2 autoComplete de dado pessoal, esperado 1. Tire a entrada de OWN_DATA se o arquivo já não tem o atributo, ou acerte a conta.",
    ]);
    expect(
      problems(
        new Map([["src/a/a.tsx", `<input autoComplete="off" />`]]),
        allowed
      )
    ).toEqual([
      "src/a/a.tsx: 0 autoComplete de dado pessoal, esperado 1. Tire a entrada de OWN_DATA se o arquivo já não tem o atributo, ou acerte a conta.",
    ]);
    expect(problems(new Map(), allowed)).toEqual([
      "src/a/a.tsx: está em OWN_DATA mas o arquivo não existe.",
    ]);
    const unsorted: OwnData[] = [
      { file: "src/b/b.tsx", uses: 0, why: "x" },
      { file: "src/a/a.tsx", uses: 0, why: " " },
    ];
    expect(
      problems(
        new Map([
          ["src/a/a.tsx", ""],
          ["src/b/b.tsx", ""],
        ]),
        unsorted
      )
    ).toEqual([
      "OWN_DATA não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a exceção precisa de um motivo (why).",
    ]);
  });
});
