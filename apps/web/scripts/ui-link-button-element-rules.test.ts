import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { blankComments, literalRanges } from "./jsx-tag-end";

/**
 * O link com a cara de um botão é o `LinkButton` (`src/ui/link-button.tsx`), o único
 * lugar onde a classe do `buttonVariants` encontra um `<a>` fora de `ui/`. A varredura lê todo `.tsx` de produção de
 * `src/` fora de `ui/`, da galeria, do laboratório, de `server/` e dos testes, e conta as chamadas de `buttonVariants(`
 * (fora de comentário e de string). Conta por arquivo, e não por elemento, porque uma chamada pode estar numa constante
 * usada num `<a>` mais longe, que uma busca de `<a … buttonVariants(` no mesmo elemento não veria.
 *
 * Todo arquivo com chamada está numa de duas listas exatas. `PENDING` é o que falta migrar, com a conta: só encolhe, e
 * cada lote apaga o seu bloco sem tocar o dos outros. `OTHER_ELEMENTS` é permanente: a chamada não está num `<a>` que a
 * peça possa escrever, e o motivo diz qual é o elemento. Entrada de arquivo sem a chamada, com outra conta ou que não
 * existe reprova nas duas.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Listed {
  readonly calls: number;
  readonly file: string;
}

interface Other extends Listed {
  readonly why: string;
}

const PENDING: readonly Listed[] = [
  // LB2
  { calls: 1, file: "src/app-shell/error-boundary.tsx" },
  { calls: 1, file: "src/app-shell/grace-notice.tsx" },
  { calls: 2, file: "src/app-shell/legal-acceptance-notice.tsx" },
  { calls: 2, file: "src/app-shell/not-found-page.tsx" },
  { calls: 1, file: "src/app-shell/screen-title.tsx" },
  { calls: 1, file: "src/sign-in/change-password-page.tsx" },
  { calls: 1, file: "src/sign-in/email-sign-in-form.tsx" },
  // LB3
  { calls: 1, file: "src/dashboard/result-chain.tsx" },
  { calls: 1, file: "src/data-export/data-export-list.tsx" },
  { calls: 3, file: "src/home/home-goal.tsx" },
  { calls: 1, file: "src/sales/sale-fields.tsx" },
  { calls: 1, file: "src/sales/sale-item-editor.tsx" },
  { calls: 1, file: "src/sales/sale-summary-panel.tsx" },
  { calls: 1, file: "src/subscription/limit-help.tsx" },
  // LB4
  { calls: 1, file: "src/catalog/product-dialog.tsx" },
  { calls: 2, file: "src/home/home-figures.tsx" },
  { calls: 1, file: "src/offline/attention-panel.tsx" },
  { calls: 1, file: "src/offline/runtime/devices-page.tsx" },
  { calls: 2, file: "src/organization/closed-store-page.tsx" },
  { calls: 1, file: "src/sign-in/entry-ui.tsx" },
];

const OTHER_ELEMENTS: readonly Other[] = [
  {
    calls: 1,
    file: "src/sales/sale-history-page.tsx",
    why: "um <button> que navega dentro do app, não um <a>",
  },
  {
    calls: 2,
    file: "src/subscription/subscription-waiting.tsx",
    why: "o PageLink, que é o outro desenho do link que navega no app",
  },
];

const CALL = /(?<![\w$])buttonVariants\(/g;

/** The `buttonVariants(` calls of a source: not the ones in a comment, in a string or in the text of an element. */
function buttonVariantsCalls(rawSource: string): number {
  const code = blankComments(rawSource);
  const literals = literalRanges(code);
  return [...code.matchAll(CALL)].filter(
    (match) =>
      !literals.some(
        ([start, end]) => match.index >= start && match.index < end
      )
  ).length;
}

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

function problems(
  sources: ReadonlyMap<string, string>,
  pending: readonly Listed[],
  other: readonly Other[]
): string[] {
  const out: string[] = [];
  const names = [...pending, ...other].map((entry) => entry.file);
  for (const name of names.filter((file, at) => names.indexOf(file) !== at)) {
    out.push(`${name}: está duas vezes em PENDING e OTHER_ELEMENTS.`);
  }
  for (const entry of other) {
    if (entry.why.trim() === "") {
      out.push(
        `${entry.file}: a entrada de OTHER_ELEMENTS precisa de um motivo.`
      );
    }
  }
  const listed = new Map<string, { list: string; calls: number }>([
    ...pending.map((entry): [string, { list: string; calls: number }] => [
      entry.file,
      { calls: entry.calls, list: "PENDING" },
    ]),
    ...other.map((entry): [string, { list: string; calls: number }] => [
      entry.file,
      { calls: entry.calls, list: "OTHER_ELEMENTS" },
    ]),
  ]);
  for (const [file, entry] of listed) {
    const source = sources.get(file);
    if (source === undefined) {
      out.push(`${file}: está em ${entry.list} mas o arquivo não existe.`);
      continue;
    }
    const found = buttonVariantsCalls(source);
    if (found !== entry.calls) {
      out.push(
        `${file}: ${found} chamada(s) de buttonVariants(, esperado ${entry.calls} em ${entry.list}. Acerte a conta, ou tire a entrada se o arquivo já usa o LinkButton.`
      );
    }
  }
  for (const [file, source] of sources) {
    if (listed.has(file) || isExempt(file)) {
      continue;
    }
    const found = buttonVariantsCalls(source);
    if (found > 0) {
      out.push(
        `${file}: ${found} chamada(s) de buttonVariants( fora de ui/. O link com a cara de um botão é o <LinkButton> de @/ui/link-button; só um elemento que não é um <a> entra em OTHER_ELEMENTS, com o motivo.`
      );
    }
  }
  return out;
}

const call = `export const X = () => <a className={buttonVariants()} href="/x">Ir</a>;`;

describe("o link com a cara de um botão é o LinkButton", () => {
  it("nenhum buttonVariants( em src/ fora das duas listas exatas", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources, PENDING, OTHER_ELEMENTS)).toEqual([]);
  });

  it("as listas não repetem arquivo, e os arquivos de OTHER_ELEMENTS não estão em PENDING", () => {
    const pending = PENDING.map((entry) => entry.file);
    const other = OTHER_ELEMENTS.map((entry) => entry.file);
    expect(new Set(pending).size).toBe(pending.length);
    expect(new Set(other).size).toBe(other.length);
    expect(pending.filter((file) => other.includes(file))).toEqual([]);
    expect(other).toEqual([
      "src/sales/sale-history-page.tsx",
      "src/subscription/subscription-waiting.tsx",
    ]);
  });

  it("controle plantado: a <a className={buttonVariants()}> num arquivo novo reprova e nomeia o arquivo", () => {
    expect(problems(new Map([["src/novo/novo.tsx", call]]), [], [])).toEqual([
      "src/novo/novo.tsx: 1 chamada(s) de buttonVariants( fora de ui/. O link com a cara de um botão é o <LinkButton> de @/ui/link-button; só um elemento que não é um <a> entra em OTHER_ELEMENTS, com o motivo.",
    ]);
  });

  it("controle plantado: a chamada em constante, em cn( e em várias linhas é contada, cada uma", () => {
    expect(
      buttonVariantsCalls(
        `const LINK = buttonVariants({ size: "sm", variant: "ghost" });\n<a className={cn(buttonVariants(\n{ size: "xl" }\n), "grow")} href="/x" />`
      )
    ).toBe(2);
    expect(
      buttonVariantsCalls(
        ["<a className={`", "$", "{buttonVariants()} w-fit`} />"].join("")
      )
    ).toBe(1);
  });

  it("o texto em comentário e em string não é lido; o import, o nome com prefixo e o LinkButton também não", () => {
    expect(
      buttonVariantsCalls(
        "// <a className={buttonVariants()} />\n/* buttonVariants({}) */\n<p>ok</p>"
      )
    ).toBe(0);
    expect(
      buttonVariantsCalls(
        `const nota = "troque buttonVariants() por LinkButton";`
      )
    ).toBe(0);
    expect(
      buttonVariantsCalls(
        `import { Button, buttonVariants } from "@/ui/button";\nconst a = myButtonVariants();\nconst b = $buttonVariants();`
      )
    ).toBe(0);
    expect(
      buttonVariantsCalls(
        `<LinkButton href="/x" variant="outline">Ir</LinkButton>`
      )
    ).toBe(0);
  });

  it("controle plantado: a lista não aceita arquivo limpo, conta errada, arquivo que sumiu nem repetido, e OTHER_ELEMENTS pede motivo", () => {
    const listed: Listed[] = [{ calls: 1, file: "src/a/a.tsx" }];
    expect(problems(new Map([["src/a/a.tsx", call]]), listed, [])).toEqual([]);
    expect(
      problems(
        new Map([["src/a/a.tsx", `<LinkButton href="/x">Ir</LinkButton>`]]),
        listed,
        []
      )
    ).toEqual([
      "src/a/a.tsx: 0 chamada(s) de buttonVariants(, esperado 1 em PENDING. Acerte a conta, ou tire a entrada se o arquivo já usa o LinkButton.",
    ]);
    expect(
      problems(new Map([["src/a/a.tsx", `${call}${call}`]]), listed, [])
    ).toEqual([
      "src/a/a.tsx: 2 chamada(s) de buttonVariants(, esperado 1 em PENDING. Acerte a conta, ou tire a entrada se o arquivo já usa o LinkButton.",
    ]);
    expect(problems(new Map(), listed, [])).toEqual([
      "src/a/a.tsx: está em PENDING mas o arquivo não existe.",
    ]);
    expect(
      problems(new Map([["src/a/a.tsx", call]]), listed, [
        { ...listed[0], why: " " } as Other,
      ])
    ).toEqual([
      "src/a/a.tsx: está duas vezes em PENDING e OTHER_ELEMENTS.",
      "src/a/a.tsx: a entrada de OTHER_ELEMENTS precisa de um motivo.",
    ]);
  });

  it("controle plantado: a entrada de OTHER_ELEMENTS também confere a conta", () => {
    const other: Other[] = [
      { calls: 2, file: "src/a/a.tsx", why: "o PageLink" },
    ];
    expect(problems(new Map([["src/a/a.tsx", call]]), [], other)).toEqual([
      "src/a/a.tsx: 1 chamada(s) de buttonVariants(, esperado 2 em OTHER_ELEMENTS. Acerte a conta, ou tire a entrada se o arquivo já usa o LinkButton.",
    ]);
  });

  it("a peça, a galeria, o laboratório e server/ não são lidos", () => {
    for (const file of [
      "src/ui/card.tsx",
      "src/ui-gallery/ui-gallery.tsx",
      "src/offline-poc/lab.tsx",
      "src/server/x/mail.tsx",
    ]) {
      expect(problems(new Map([[file, call]]), [], [])).toEqual([]);
    }
  });
});
