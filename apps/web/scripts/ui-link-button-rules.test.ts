import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md (regra 9): `variant="link"` é o link dentro de uma frase. Ação sozinha, em cartão ou em linha, é
 * `variant="ghost"` `size="sm"`. A varredura lê todo `.tsx` de produção de `src/` e reprova `<Button … variant="link"`,
 * também quando o botão vai dentro de `render={<Button … />}`, fora da lista exata `ALLOWED`: cada arquivo traz a
 * conta de usos e o motivo. Entrada que já não acha o `variant="link"` no arquivo (ou com outra conta) reprova.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Allowed {
  readonly file: string;
  readonly uses: number;
  readonly why: string;
}

const ALLOWED: readonly Allowed[] = [
  {
    file: "src/catalog/products-page-parts.tsx",
    uses: 2,
    why: "o Desfazer e a ação do aviso de resultado fecham a frase do aviso e são lidos junto com ela",
  },
  {
    file: "src/expenses/expense-fields.tsx",
    uses: 1,
    why: "o Desfazer fecha a frase do aviso de resultado",
  },
  {
    file: "src/ui-gallery/ui-gallery.tsx",
    uses: 1,
    why: "a galeria mostra a variante link de exemplo",
  },
  {
    file: "src/ui/toast.tsx",
    uses: 1,
    why: "a ação do Toast fecha a frase do aviso",
  },
];

const TAG_BOUNDARY = /[\s/>]/;
const LINK_VARIANT =
  /\bvariant=(?:"link"|'link'|\{[^{}]*["'`]link["'`][^{}]*\})/;

const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT_OR_STRING, (_match, quoted?: string) => quoted ?? "");

/** The opening tags of every `<Button`, nested ones included: the end is the first `>` outside braces and strings. */
function buttonTags(rawSource: string): string[] {
  const source = withoutComments(rawSource);
  const tags: string[] = [];
  let from = source.indexOf("<Button");
  while (from !== -1) {
    const after = source[from + "<Button".length] ?? "";
    if (TAG_BOUNDARY.test(after)) {
      let end = from + "<Button".length;
      let depth = 0;
      let quote: string | null = null;
      for (; end < source.length; end += 1) {
        const ch = source[end] ?? "";
        if (quote !== null) {
          if (ch === "\\") {
            end += 1;
          } else if (ch === quote) {
            quote = null;
          }
        } else if (ch === '"' || ch === "'" || (ch === "`" && depth > 0)) {
          quote = ch;
        } else if (ch === "{") {
          depth += 1;
        } else if (ch === "}") {
          depth -= 1;
        } else if (ch === ">" && depth === 0) {
          break;
        }
      }
      tags.push(source.slice(from, end + 1));
    }
    from = source.indexOf("<Button", from + 1);
  }
  return tags;
}

const linkButtons = (source: string) =>
  buttonTags(source).filter((tag) => LINK_VARIANT.test(tag)).length;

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
  allowed: readonly Allowed[]
): string[] {
  const out: string[] = [];
  if (!isSorted(allowed.map((entry) => entry.file))) {
    out.push("ALLOWED não está em ordem alfabética, sem repetir arquivo.");
  }
  const exact = new Map(allowed.map((entry) => [entry.file, entry]));
  for (const entry of allowed) {
    if (entry.why.trim() === "") {
      out.push(`${entry.file}: a exceção precisa de um motivo (why).`);
    }
  }
  for (const [file, source] of sources) {
    const found = linkButtons(source);
    const entry = exact.get(file);
    if (found === 0 && entry === undefined) {
      continue;
    }
    if (entry === undefined) {
      out.push(
        `${file}: ${found} <Button variant="link" fora de uma frase. Ação sozinha é variant="ghost" size="sm" (DESIGN.md, regra 9); só o link dentro de um parágrafo ou o botão que fecha a frase de um aviso fica em link, e então entra em ALLOWED com o motivo.`
      );
    } else if (found !== entry.uses) {
      out.push(
        `${file}: ${found} <Button variant="link", esperado ${entry.uses}. Tire a entrada de ALLOWED se o arquivo já não usa o link, ou acerte a conta.`
      );
    }
  }
  for (const entry of allowed) {
    if (!sources.has(entry.file)) {
      out.push(`${entry.file}: está em ALLOWED mas o arquivo não existe.`);
    }
  }
  return out;
}

describe("variant link só em link dentro de frase", () => {
  it("nenhum <Button variant=link de src/ fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources, ALLOWED)).toEqual([]);
  });

  it("lê o fim do botão fora de chaves e de textos, e o botão dentro de render", () => {
    expect(
      linkButtons(
        `<Button onClick={() => go(a > b)} title="a > b" variant="link">Ir</Button>`
      )
    ).toBe(1);
    expect(
      linkButtons(
        `<CollapsibleTrigger render={<Button size="sm" type="button" variant="link" />}>Alterar</CollapsibleTrigger>`
      )
    ).toBe(1);
    expect(
      linkButtons(
        `<Button render={<Button variant="link" />} variant="link">x</Button>`
      )
    ).toBe(2);
    expect(
      linkButtons(`<Button variant={open ? "link" : "ghost"}>x</Button>`)
    ).toBe(1);
  });

  it("controle plantado: o botão sozinho em link fora da lista reprova", () => {
    const sources = new Map([
      ["src/novo/novo.tsx", `<Button variant="link">Trocar</Button>`],
    ]);
    expect(problems(sources, [])).toEqual([
      'src/novo/novo.tsx: 1 <Button variant="link" fora de uma frase. Ação sozinha é variant="ghost" size="sm" (DESIGN.md, regra 9); só o link dentro de um parágrafo ou o botão que fecha a frase de um aviso fica em link, e então entra em ALLOWED com o motivo.',
    ]);
  });

  it("controle plantado: dentro da lista passa, e um uso a mais reprova", () => {
    const allowed: Allowed[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    const one = `<Button variant="link">Desfazer</Button>`;
    expect(problems(new Map([["src/a/a.tsx", one]]), allowed)).toEqual([]);
    expect(
      problems(new Map([["src/a/a.tsx", `${one}${one}`]]), allowed)
    ).toEqual([
      'src/a/a.tsx: 2 <Button variant="link", esperado 1. Tire a entrada de ALLOWED se o arquivo já não usa o link, ou acerte a conta.',
    ]);
  });

  it("controle plantado: a lista não aceita arquivo que já não tem o link, nem arquivo que sumiu", () => {
    const allowed: Allowed[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    expect(
      problems(
        new Map([["src/a/a.tsx", `<Button variant="ghost">Desfazer</Button>`]]),
        allowed
      )
    ).toEqual([
      'src/a/a.tsx: 0 <Button variant="link", esperado 1. Tire a entrada de ALLOWED se o arquivo já não usa o link, ou acerte a conta.',
    ]);
    expect(problems(new Map(), allowed)).toEqual([
      "src/a/a.tsx: está em ALLOWED mas o arquivo não existe.",
    ]);
  });

  it("controle plantado: variant=link em comentário não conta; lista fora de ordem ou sem motivo reprova", () => {
    expect(
      linkButtons(`// <Button variant="link">x</Button>
        <Button variant="ghost" size="sm">x</Button>`)
    ).toBe(0);
    const unsorted: Allowed[] = [
      { file: "src/b/b.tsx", uses: 1, why: "x" },
      { file: "src/a/a.tsx", uses: 1, why: " " },
    ];
    const link = `<Button variant="link">x</Button>`;
    expect(
      problems(
        new Map([
          ["src/a/a.tsx", link],
          ["src/b/b.tsx", link],
        ]),
        unsorted
      )
    ).toEqual([
      "ALLOWED não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a exceção precisa de um motivo (why).",
    ]);
  });
});
