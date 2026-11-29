import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md (família de entrada): todo link que abre em outra aba diz "abre em outra aba" ao leitor de tela, com
 * `<NewTabHint />` (`src/ui/new-tab-hint.tsx`), e leva `noopener` no `rel`. A varredura lê todo `.tsx` de produção de
 * `src/`, acha cada elemento com `target="_blank"` e reprova o que não traz `<NewTabHint` nem `NEW_TAB_HINT` no
 * conteúdo (um elemento sem fechamento, como `<a target="_blank" />`, não tem conteúdo e reprova) e o que não traz
 * `noopener`. O `rel` não tem exceção; a dica só tem as de `ALLOWED`: cada arquivo traz a conta de usos e o motivo.
 * Entrada que já não acha o uso (ou com outra conta) reprova.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Allowed {
  readonly file: string;
  readonly uses: number;
  readonly why: string;
}

const ALLOWED: readonly Allowed[] = [
  {
    file: "src/subscription/subscription-commands.tsx",
    uses: 1,
    why: "a frase em volta já diz que a página abriu em outra aba",
  },
];

const BLANK_TARGET =
  /\btarget=(?:"_blank"|'_blank'|\{[^{}]*["'`]_blank["'`][^{}]*\})/;
const REL = /\brel=(?:"[^"]*"|'[^']*'|\{[^{}]*\})/;
const NOOPENER = /\bnoopener\b/;
const HINT = /<NewTabHint\b|\bNEW_TAB_HINT\b/;
const TAG_START = /<([A-Za-z][\w.]*)(?=[\s/>])/g;
const TAG_BOUNDARY = /[\s/>]/;

const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT_OR_STRING, (_match, quoted?: string) => quoted ?? "");

/** The index of the `>` that closes the opening tag that starts at `from`: the first one outside braces and strings. */
function tagEnd(source: string, from: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let end = from + 1; end < source.length; end += 1) {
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
      return end;
    }
  }
  return source.length - 1;
}

/** What sits between the tag that ends at `openEnd` and its own closing tag; null when the tag closes itself. */
function contentOf(
  source: string,
  name: string,
  openEnd: number
): string | null {
  if (source[openEnd - 1] === "/") {
    return null;
  }
  const escaped = name.replaceAll(".", String.raw`\.`);
  const sameName = new RegExp(`<(/?)${escaped}(?=[\\s/>])`, "g");
  sameName.lastIndex = openEnd + 1;
  let depth = 1;
  for (let hit = sameName.exec(source); hit; hit = sameName.exec(source)) {
    if (hit[1] === "/") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openEnd + 1, hit.index);
      }
    } else if (source[tagEnd(source, hit.index) - 1] !== "/") {
      depth += 1;
    }
  }
  return source.slice(openEnd + 1);
}

interface NewTabElement {
  readonly hasHint: boolean;
  readonly hasNoopener: boolean;
  readonly name: string;
}

function newTabElements(rawSource: string): NewTabElement[] {
  const source = withoutComments(rawSource);
  const found: NewTabElement[] = [];
  TAG_START.lastIndex = 0;
  for (let hit = TAG_START.exec(source); hit; hit = TAG_START.exec(source)) {
    const after = source[hit.index + hit[0].length] ?? "";
    if (!TAG_BOUNDARY.test(after)) {
      continue;
    }
    const end = tagEnd(source, hit.index);
    const tag = source.slice(hit.index, end + 1);
    if (!BLANK_TARGET.test(tag)) {
      continue;
    }
    const name = hit[1] ?? "";
    const content = contentOf(source, name, end);
    found.push({
      hasHint: content !== null && HINT.test(content),
      hasNoopener: NOOPENER.test(REL.exec(tag)?.[0] ?? ""),
      name,
    });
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
    const elements = newTabElements(source);
    const withoutHint = elements.filter((element) => !element.hasHint).length;
    const entry = exact.get(file);
    const unsafe = elements.filter((element) => !element.hasNoopener).length;
    if (unsafe > 0) {
      out.push(
        `${file}: ${unsafe} link com target="_blank" sem noopener no rel. Escreva rel="noopener noreferrer".`
      );
    }
    if (entry === undefined && withoutHint > 0) {
      out.push(
        `${file}: ${withoutHint} link com target="_blank" sem <NewTabHint /> no conteúdo. O leitor de tela precisa ouvir "abre em outra aba" (DESIGN.md); importe NewTabHint de "@/ui/new-tab-hint" e ponha-o depois do texto.`
      );
    } else if (entry !== undefined && withoutHint !== entry.uses) {
      out.push(
        `${file}: ${withoutHint} link com target="_blank" sem a dica, esperado ${entry.uses}. Tire a entrada de ALLOWED se o arquivo já não tem o link, ou acerte a conta.`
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

describe("link que abre em outra aba avisa o leitor de tela", () => {
  it("todo target=_blank de src/ traz NewTabHint e noopener, fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    const total = [...sources.values()].reduce(
      (sum, source) => sum + newTabElements(source).length,
      0
    );
    expect(total).toBeGreaterThanOrEqual(16);
    expect(problems(sources, ALLOWED)).toEqual([]);
  });

  it("controle plantado: o link sem a dica reprova, e com <NewTabHint /> passa", () => {
    const rel = 'rel="noopener noreferrer"';
    expect(
      problems(
        new Map([
          ["src/novo/novo.tsx", `<a ${rel} target="_blank">Termos</a>`],
        ]),
        []
      )
    ).toEqual([
      'src/novo/novo.tsx: 1 link com target="_blank" sem <NewTabHint /> no conteúdo. O leitor de tela precisa ouvir "abre em outra aba" (DESIGN.md); importe NewTabHint de "@/ui/new-tab-hint" e ponha-o depois do texto.',
    ]);
    for (const ok of [
      `<a ${rel} target="_blank">Termos<NewTabHint /></a>`,
      `<TextLink href={x} ${rel} target="_blank">Termos <NewTabHint /></TextLink>`,
      `<a ${rel} target="_blank">Termos<span className="sr-only"> ({NEW_TAB_HINT})</span></a>`,
    ]) {
      expect(problems(new Map([["src/novo/novo.tsx", ok]]), [])).toEqual([]);
    }
  });

  it("controle plantado: o rel sem noopener, ou sem rel, reprova", () => {
    const hint = "Termos<NewTabHint />";
    const message =
      'src/novo/novo.tsx: 1 link com target="_blank" sem noopener no rel. Escreva rel="noopener noreferrer".';
    for (const bad of [
      `<a target="_blank">${hint}</a>`,
      `<a rel="noreferrer" target="_blank">${hint}</a>`,
      `<a rel={"noreferrer"} target={"_blank"}>${hint}</a>`,
    ]) {
      expect(problems(new Map([["src/novo/novo.tsx", bad]]), [])).toEqual([
        message,
      ]);
    }
    expect(
      problems(
        new Map([
          [
            "src/novo/novo.tsx",
            `<a rel={"noopener"} target={"_blank"}>${hint}</a>`,
          ],
        ]),
        []
      )
    ).toEqual([]);
  });

  it("controle plantado: lê o conteúdo do elemento certo, em elementos aninhados e sem fechamento", () => {
    const rel = 'rel="noopener noreferrer"';
    expect(
      newTabElements(
        `<TextLink ${rel} target="_blank" onClick={() => a > b}>Um</TextLink><TextLink ${rel} target="_blank">Dois<NewTabHint /></TextLink>`
      ).map((element) => element.hasHint)
    ).toEqual([false, true]);
    expect(
      newTabElements(
        `<a ${rel} target="_blank"><a>Dentro</a><NewTabHint /></a>`
      ).map((element) => element.hasHint)
    ).toEqual([true]);
    expect(
      newTabElements(`<a ${rel} target="_blank" />`).map(
        (element) => element.hasHint
      )
    ).toEqual([false]);
    expect(
      newTabElements(
        `// <a target="_blank">x</a>\n/* <a target="_blank">y</a> */\nconst a = 1;`
      )
    ).toEqual([]);
  });

  it("controle plantado: a lista só aceita a conta exata, arquivo que existe e motivo", () => {
    const allowed: Allowed[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    const bare = `<a rel="noopener" target="_blank">Ir</a>`;
    expect(problems(new Map([["src/a/a.tsx", bare]]), allowed)).toEqual([]);
    expect(
      problems(new Map([["src/a/a.tsx", `${bare}${bare}`]]), allowed)
    ).toEqual([
      'src/a/a.tsx: 2 link com target="_blank" sem a dica, esperado 1. Tire a entrada de ALLOWED se o arquivo já não tem o link, ou acerte a conta.',
    ]);
    expect(
      problems(
        new Map([
          [
            "src/a/a.tsx",
            `<a rel="noopener" target="_blank">Ir<NewTabHint /></a>`,
          ],
        ]),
        allowed
      )
    ).toEqual([
      'src/a/a.tsx: 0 link com target="_blank" sem a dica, esperado 1. Tire a entrada de ALLOWED se o arquivo já não tem o link, ou acerte a conta.',
    ]);
    expect(problems(new Map(), allowed)).toEqual([
      "src/a/a.tsx: está em ALLOWED mas o arquivo não existe.",
    ]);
    const unsorted: Allowed[] = [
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
      "ALLOWED não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a exceção precisa de um motivo (why).",
    ]);
  });
});
