import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md (link de texto): o link para ir a outro lugar a partir de um texto é o `TextLink` (`src/ui/text-link.tsx`),
 * o único lugar da classe do sublinhado. `TEXT_LINK` e `INLINE_LINK` de `sign-in/entry-ui.tsx` são a classe do
 * `TextLink` num texto, e uma `<a className={TEXT_LINK}>` escapa da regra do sublinhado sem escrever a palavra. A
 * varredura lê todo `.tsx` de produção de `src/` fora de `ui/`, da galeria, do laboratório e de `server/`, e reprova a
 * `<a` cujo `className` cite `TEXT_LINK` ou `INLINE_LINK`, menos nos arquivos de `PENDENTES`.
 *
 * `PENDENTES` é a lista exata dos arquivos que ainda escrevem a âncora, com a conta e o motivo de cada um. A lista só
 * encolhe: entrada de arquivo que já não tem a âncora, com outra conta, ou que não existe, reprova. O `<button>` com
 * `INLINE_LINK` não é âncora e não é lido.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Pendente {
  readonly anchors: number;
  readonly file: string;
  readonly motivo: string;
}

const PENDENTES: readonly Pendente[] = [
  {
    anchors: 1,
    file: "src/catalog/product-delete-dialog.tsx",
    motivo: "PR 1936",
  },
  {
    anchors: 1,
    file: "src/legal/acceptance/acceptance-page.tsx",
    motivo: "t2368/t2374",
  },
  {
    anchors: 3,
    file: "src/legal/legal-page.tsx",
    motivo:
      "texto legal, com a constante INLINE_LINK própria: exceção escrita do DESIGN.md (link de texto)",
  },
  {
    anchors: 3,
    file: "src/organization/closed-store-page.tsx",
    motivo: "t2291",
  },
  {
    anchors: 3,
    file: "src/sign-in/entry-ui.tsx",
    motivo: "t2298: o arquivo que exporta as duas constantes",
  },
];

const COMMENT =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT, (_match, quoted?: string) => quoted ?? "");

const TAG_BOUNDARY = /\s/;
const LINK_CONSTANT = /\b(?:INLINE_)?(?:TEXT_LINK(?:_CLASS)?|INLINE_LINK)\b/;
const CLASS_NAME = /\bclassName=/;

/** The opening tags of every `<a`: the end comes from `jsxTagEnd`, so a `>` in a string, a handler or the text of a JSX element inside `{...}` does not cut it. */
function anchorTags(rawSource: string): string[] {
  const source = withoutComments(rawSource);
  const tags: string[] = [];
  let from = source.indexOf("<a");
  while (from !== -1) {
    const after = source[from + "<a".length] ?? "";
    let end = from + "<a".length;
    if (TAG_BOUNDARY.test(after)) {
      end = jsxTagEnd(source, end);
      tags.push(source.slice(from, end + 1));
    }
    from = source.indexOf("<a", from + 1);
  }
  return tags;
}

const handWrittenAnchors = (source: string) =>
  anchorTags(source).filter(
    (tag) => CLASS_NAME.test(tag) && LINK_CONSTANT.test(tag)
  ).length;

const EXEMPT_DIRS: readonly { dir: string; why: string }[] = [
  { dir: "src/offline-poc/", why: "laboratório, fora das telas do app" },
  { dir: "src/server/", why: "Worker e e-mails, sem a peça do app" },
  { dir: "src/ui-gallery/", why: "galeria das peças" },
  { dir: "src/ui/", why: "a peça é o lugar da classe" },
];
const isExempt = (file: string) =>
  EXEMPT_DIRS.some((entry) => file.startsWith(entry.dir));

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
  pendentes: readonly Pendente[]
): string[] {
  const out: string[] = [];
  if (!isSorted(pendentes.map((entry) => entry.file))) {
    out.push("PENDENTES não está em ordem alfabética, sem repetir arquivo.");
  }
  const listed = new Map(pendentes.map((entry) => [entry.file, entry]));
  for (const entry of pendentes) {
    if (entry.motivo.trim() === "") {
      out.push(`${entry.file}: a entrada de PENDENTES precisa de um motivo.`);
    }
    const source = sources.get(entry.file);
    if (source === undefined) {
      out.push(`${entry.file}: está em PENDENTES mas o arquivo não existe.`);
      continue;
    }
    const found = handWrittenAnchors(source);
    if (found !== entry.anchors) {
      out.push(
        `${entry.file}: ${found} âncora(s) com TEXT_LINK ou INLINE_LINK, esperado ${entry.anchors}. Acerte a conta, ou tire a entrada de PENDENTES se o arquivo já usa o TextLink.`
      );
    }
  }
  for (const [file, source] of sources) {
    if (listed.has(file) || isExempt(file)) {
      continue;
    }
    const found = handWrittenAnchors(source);
    if (found > 0) {
      out.push(
        `${file}: ${found} <a className={TEXT_LINK|INLINE_LINK}> à mão. O link de texto é o <TextLink> de @/ui/text-link (DESIGN.md, link de texto): sem prop para o link na própria linha, com \`inline\` para o link dentro da frase.`
      );
    }
  }
  return out;
}

describe("link de texto é o TextLink", () => {
  it("nenhuma <a className={TEXT_LINK|INLINE_LINK}> em src/ fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources, PENDENTES)).toEqual([]);
  });

  it("controle plantado: a âncora com TEXT_LINK num arquivo novo reprova e nomeia o arquivo", () => {
    const sources = new Map([
      [
        "src/novo/novo.tsx",
        `export const X = () => <a className={TEXT_LINK} href="/x">Ir</a>;`,
      ],
    ]);
    expect(problems(sources, [])).toEqual([
      "src/novo/novo.tsx: 1 <a className={TEXT_LINK|INLINE_LINK}> à mão. O link de texto é o <TextLink> de @/ui/text-link (DESIGN.md, link de texto): sem prop para o link na própria linha, com `inline` para o link dentro da frase.",
    ]);
  });

  it("controle plantado: INLINE_LINK em template e em várias linhas reprova; o TextLink passa", () => {
    expect(
      handWrittenAnchors(
        `<a\n  className={\`\${INLINE_LINK} text-foreground\`}\n  href="/x"\n>Ir</a>`
      )
    ).toBe(1);
    expect(
      handWrittenAnchors("<a className={cn(onClick(a > b), INLINE_LINK)}>x</a>")
    ).toBe(1);
    expect(
      handWrittenAnchors(
        `<a className="p-2" title={a ? <i>d'água}</i> : null}>{TEXT_LINK}</a>`
      )
    ).toBe(0);
    expect(handWrittenAnchors(`<TextLink href="/x">Ir</TextLink>`)).toBe(0);
    expect(
      handWrittenAnchors(`<TextLink className="whitespace-nowrap" inline />`)
    ).toBe(0);
    expect(
      problems(
        new Map([["src/novo/novo.tsx", `<TextLink href="/x">Ir</TextLink>`]]),
        []
      )
    ).toEqual([]);
  });

  it("controle plantado: a âncora escrita dentro dos atributos de outra também é lida (a de fora e a de dentro contam, cada uma)", () => {
    expect(
      handWrittenAnchors(
        `<a href="/x" render={<a className={TEXT_LINK} href="/y">y</a>}>x</a>`
      )
    ).toBe(2);
    expect(
      handWrittenAnchors(
        "<a className={TEXT_LINK} render={<a className={INLINE_LINK} />}>x</a>"
      )
    ).toBe(2);
    expect(
      handWrittenAnchors(`<a href="/x" render={<a className="p-2" />}>x</a>`)
    ).toBe(0);
  });

  it("o texto em comentário não é lido; o botão com a constante, o prefixo de nome e a âncora sem ela também não", () => {
    expect(
      handWrittenAnchors(
        `// <a className={TEXT_LINK} href="/x">Ir</a>\n/* <a className={INLINE_LINK}>x</a> */\n<p>ok</p>`
      )
    ).toBe(0);
    expect(
      handWrittenAnchors("<button className={INLINE_LINK}>Sair</button>")
    ).toBe(0);
    expect(
      handWrittenAnchors(`<a className={MY_TEXT_LINK_CLASS} href="/x">x</a>`)
    ).toBe(0);
    expect(
      handWrittenAnchors(`<a className="p-2" href="/x">{TEXT_LINK}</a>`)
    ).toBe(0);
    expect(
      handWrittenAnchors(`<a className={TEXT_LINK_CLASS} href="/x">x</a>`)
    ).toBe(1);
    expect(
      handWrittenAnchors(
        `<a className={INLINE_TEXT_LINK_CLASS} href="/x">x</a>`
      )
    ).toBe(1);
    expect(handWrittenAnchors("<abbr className={TEXT_LINK}>x</abbr>")).toBe(0);
  });

  it("controle plantado: a lista não aceita arquivo limpo, conta errada, arquivo que sumiu, fora de ordem ou sem motivo", () => {
    const anchor = `<a className={TEXT_LINK} href="/x">Ir</a>`;
    const listed: Pendente[] = [
      { anchors: 1, file: "src/a/a.tsx", motivo: "t1" },
    ];
    expect(problems(new Map([["src/a/a.tsx", anchor]]), listed)).toEqual([]);
    expect(
      problems(
        new Map([["src/a/a.tsx", `<TextLink href="/x">Ir</TextLink>`]]),
        listed
      )
    ).toEqual([
      "src/a/a.tsx: 0 âncora(s) com TEXT_LINK ou INLINE_LINK, esperado 1. Acerte a conta, ou tire a entrada de PENDENTES se o arquivo já usa o TextLink.",
    ]);
    expect(
      problems(new Map([["src/a/a.tsx", `${anchor}${anchor}`]]), listed)
    ).toEqual([
      "src/a/a.tsx: 2 âncora(s) com TEXT_LINK ou INLINE_LINK, esperado 1. Acerte a conta, ou tire a entrada de PENDENTES se o arquivo já usa o TextLink.",
    ]);
    expect(problems(new Map(), listed)).toEqual([
      "src/a/a.tsx: está em PENDENTES mas o arquivo não existe.",
    ]);
    const unsorted: Pendente[] = [
      { anchors: 1, file: "src/b/b.tsx", motivo: "t1" },
      { anchors: 1, file: "src/a/a.tsx", motivo: " " },
    ];
    expect(
      problems(
        new Map([
          ["src/a/a.tsx", anchor],
          ["src/b/b.tsx", anchor],
        ]),
        unsorted
      )
    ).toEqual([
      "PENDENTES não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a entrada de PENDENTES precisa de um motivo.",
    ]);
  });

  it("a peça, a galeria, o laboratório e server/ não são lidos", () => {
    const anchor = `<a className={TEXT_LINK} href="/x">Ir</a>`;
    for (const file of [
      "src/ui/text-link.tsx",
      "src/ui-gallery/ui-gallery.tsx",
      "src/offline-poc/lab.tsx",
      "src/server/x/mail.tsx",
    ]) {
      expect(problems(new Map([[file, anchor]]), [])).toEqual([]);
    }
  });
});
