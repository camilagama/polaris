import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md ("Estados e feedback", campos desabilitados e controle desligado com motivo): um controle que fica ligado mas segurado (`aria-disabled`, com o motivo em
 * `aria-describedby`) tem a aparência do desligado. O `Button` traz as duas classes e o `DropdownMenuItem` também
 * (`src/ui/dropdown-menu.tsx`), ao lado das do `data-disabled:`; quem usa a peça não as escreve de novo. A varredura lê
 * todo `.tsx` de produção de `src/` fora de `ui/` e reprova `aria-disabled:pointer-events-none` e
 * `aria-disabled:opacity-50`, menos nos arquivos de `PENDENTES`.
 *
 * `PENDENTES` é a lista exata dos arquivos que ainda repetem a dupla num `Button` (sem efeito: o `Button` já a tem),
 * cada um com o motivo de não ter saído. A lista só encolhe: entrada de arquivo que já não tem a classe, ou que não
 * existe, reprova. O `ui/` não é lido: a peça é o lugar das classes e o `filter-bar.tsx` as desfaz de propósito no item
 * que traz o motivo escrito dentro.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Pendente {
  readonly file: string;
  readonly motivo: string;
}

const PENDENTES: readonly Pendente[] = [
  {
    file: "src/dashboard/goal-card.tsx",
    motivo:
      "Button com a dupla repetida, sem efeito (o Button já a traz); a limpeza é de outra tarefa",
  },
  {
    file: "src/organization/closed-queue-section.tsx",
    motivo:
      "Button com a dupla repetida, sem efeito (o Button já a traz); a limpeza é de outra tarefa",
  },
  {
    file: "src/organization/closed-store-page.tsx",
    motivo:
      "Button com a dupla repetida, sem efeito (o Button já a traz); a limpeza é de outra tarefa",
  },
  {
    file: "src/sales/sale-payment-section.tsx",
    motivo:
      "Button com a dupla repetida, sem efeito (o Button já a traz); a limpeza é de outra tarefa",
  },
  {
    file: "src/subscription/subscription-commands.tsx",
    motivo:
      "Button com a dupla repetida, sem efeito (o Button já a traz); a limpeza é de outra tarefa",
  },
];

const PIECE = "src/ui/dropdown-menu.tsx";
const OFF_CLASSES = [
  "aria-disabled:pointer-events-none",
  "aria-disabled:opacity-50",
] as const;
const DATA_DISABLED_CLASSES = [
  "data-disabled:pointer-events-none",
  "data-disabled:opacity-50",
] as const;
const ITEM_CLASS_START = '"group/dropdown-menu-item ';

const COMMENT =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT, (_match, quoted?: string) => quoted ?? "");

const WHITESPACE = /\s+/;
const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;
const EXEMPT_DIRS: readonly { dir: string; why: string }[] = [
  { dir: "src/offline-poc/", why: "laboratório, fora das telas do app" },
  { dir: "src/server/", why: "Worker, sem item de menu" },
  { dir: "src/ui-gallery/", why: "galeria das peças" },
  { dir: "src/ui/", why: "as peças são o lugar das classes" },
];
const isExempt = (file: string) =>
  EXEMPT_DIRS.some((entry) => file.startsWith(entry.dir));

const FILTER_BAR = "src/ui/filter-bar.tsx";
const UNDO_CLASSES = [
  "aria-disabled:pointer-events-auto",
  "aria-disabled:opacity-100",
] as const;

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

const usesOffClass = (source: string) => {
  const text = withoutComments(source);
  return OFF_CLASSES.some((name) => text.includes(name));
};

/** The base class string of `DropdownMenuItem`: the string literal that starts with its group name. */
function itemBaseClass(source: string): string | null {
  const start = source.indexOf(ITEM_CLASS_START);
  if (start === -1) {
    return null;
  }
  const end = source.indexOf('"', start + 1);
  return end === -1 ? null : source.slice(start + 1, end);
}

function pieceProblems(source: string): string[] {
  const base = itemBaseClass(source);
  if (base === null) {
    return [
      `${PIECE}: não achei a classe base do DropdownMenuItem (a que começa com ${ITEM_CLASS_START.trim()}).`,
    ];
  }
  const tokens = new Set(base.split(WHITESPACE));
  return [...OFF_CLASSES, ...DATA_DISABLED_CLASSES]
    .filter((name) => !tokens.has(name))
    .map(
      (name) =>
        `${PIECE}: a classe base do DropdownMenuItem perdeu ${name}. O item segurado por aria-disabled tem a aparência do desligado vindo da peça.`
    );
}

interface Undo {
  readonly classes: readonly string[];
  readonly file: string;
  readonly fn: string;
  readonly why: string;
}

const UNDOS: readonly Undo[] = [
  {
    classes: UNDO_CLASSES,
    file: FILTER_BAR,
    fn: "FieldItem",
    why: "o item bloqueado traz o motivo escrito dentro e não esmaece",
  },
  {
    classes: ["aria-disabled:opacity-100"],
    file: "src/sales/sale-actions-menu.tsx",
    fn: "ActionItem",
    why: "o item desligado só esmaece o nome, nunca o motivo ao lado (o disabled do Base UI também põe aria-disabled)",
  },
];

/** The function of a menu item that undoes what the piece dims: the classes must stay in that function. */
function undoProblems(undo: Undo, source: string): string[] {
  const start = source.indexOf(`function ${undo.fn}(`);
  const end = source.indexOf("\nfunction ", start + 1);
  const body =
    start === -1 ? "" : source.slice(start, end === -1 ? undefined : end);
  return undo.classes
    .filter((name) => !body.includes(name))
    .map((name) => `${undo.file}: ${undo.fn} perdeu ${name}. ${undo.why}.`);
}

function problems(
  sources: ReadonlyMap<string, string>,
  pendentes: readonly Pendente[]
): string[] {
  const out: string[] = [];
  if (!isSorted(pendentes.map((entry) => entry.file))) {
    out.push("PENDENTES não está em ordem alfabética, sem repetir arquivo.");
  }
  const listed = new Set(pendentes.map((entry) => entry.file));
  for (const entry of pendentes) {
    if (entry.motivo.trim() === "") {
      out.push(`${entry.file}: a entrada de PENDENTES precisa de um motivo.`);
    }
    const source = sources.get(entry.file);
    if (source === undefined) {
      out.push(`${entry.file}: está em PENDENTES mas o arquivo não existe.`);
    } else if (!usesOffClass(source)) {
      out.push(
        `${entry.file}: está em PENDENTES mas já não escreve ${OFF_CLASSES.join(" nem ")}. Tire a entrada da lista.`
      );
    }
  }
  for (const [file, source] of sources) {
    if (!(listed.has(file) || isExempt(file)) && usesOffClass(source)) {
      out.push(
        `${file}: escreve ${OFF_CLASSES.join(" ou ")} à mão. O DropdownMenuItem e o Button já trazem a aparência do aria-disabled (src/ui); tire a classe.`
      );
    }
  }
  return out;
}

describe("o item de menu segurado por aria-disabled tem a aparência vinda da peça", () => {
  it("a classe base do DropdownMenuItem traz as classes do aria-disabled e as do data-disabled", () => {
    expect(pieceProblems(readFileSync(join(web, PIECE), "utf8"))).toEqual([]);
  });

  it("o item do filtro e o da venda desfazem o esmaecido, para o motivo escrito dentro continuar legível", () => {
    for (const undo of UNDOS) {
      expect(
        undoProblems(undo, readFileSync(join(web, undo.file), "utf8"))
      ).toEqual([]);
    }
  });

  it("nenhum .tsx de src/ fora de ui/ repete as classes, fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources, PENDENTES)).toEqual([]);
  });

  it("controle plantado: o item com a classe à mão, num arquivo novo, reprova e nomeia o arquivo", () => {
    const novo = new Map([
      [
        "src/novo/novo.tsx",
        `<DropdownMenuItem className="aria-disabled:opacity-50">Anular</DropdownMenuItem>`,
      ],
    ]);
    expect(problems(novo, [])).toEqual([
      "src/novo/novo.tsx: escreve aria-disabled:pointer-events-none ou aria-disabled:opacity-50 à mão. O DropdownMenuItem e o Button já trazem a aparência do aria-disabled (src/ui); tire a classe.",
    ]);
  });

  it("controle plantado: ui/ não é lido, e o comentário não conta", () => {
    expect(
      problems(
        new Map([
          [
            "src/ui/filter-bar.tsx",
            `<DropdownMenuItem className="aria-disabled:opacity-100 aria-disabled:opacity-50" />`,
          ],
          [
            "src/novo/novo.tsx",
            "// aria-disabled:opacity-50\n/* aria-disabled:pointer-events-none */\nconst a = 1;",
          ],
        ]),
        []
      )
    ).toEqual([]);
  });

  it("controle plantado: a lista só aceita arquivo que existe, que ainda tem a classe, com motivo e em ordem", () => {
    const pendentes: Pendente[] = [{ file: "src/a/a.tsx", motivo: "teste" }];
    const comClasse = `const OFF = "aria-disabled:opacity-50";`;
    expect(problems(new Map([["src/a/a.tsx", comClasse]]), pendentes)).toEqual(
      []
    );
    expect(
      problems(new Map([["src/a/a.tsx", "const a = 1;"]]), pendentes)
    ).toEqual([
      "src/a/a.tsx: está em PENDENTES mas já não escreve aria-disabled:pointer-events-none nem aria-disabled:opacity-50. Tire a entrada da lista.",
    ]);
    expect(problems(new Map(), pendentes)).toEqual([
      "src/a/a.tsx: está em PENDENTES mas o arquivo não existe.",
    ]);
    const bagunçada: Pendente[] = [
      { file: "src/b/b.tsx", motivo: "x" },
      { file: "src/a/a.tsx", motivo: " " },
    ];
    expect(
      problems(
        new Map([
          ["src/a/a.tsx", comClasse],
          ["src/b/b.tsx", comClasse],
        ]),
        bagunçada
      )
    ).toEqual([
      "PENDENTES não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a entrada de PENDENTES precisa de um motivo.",
    ]);
  });

  it("controle plantado: a peça sem uma das classes reprova e a classe base não achada também", () => {
    const base = [...OFF_CLASSES, ...DATA_DISABLED_CLASSES].join(" ");
    expect(
      pieceProblems(`cn("group/dropdown-menu-item ${base}", className)`)
    ).toEqual([]);
    expect(
      pieceProblems(
        `cn("group/dropdown-menu-item ${base.replace(" aria-disabled:opacity-50", "")}", className)`
      )
    ).toEqual([
      "src/ui/dropdown-menu.tsx: a classe base do DropdownMenuItem perdeu aria-disabled:opacity-50. O item segurado por aria-disabled tem a aparência do desligado vindo da peça.",
    ]);
    expect(pieceProblems("cn('relative', className)")).toEqual([
      'src/ui/dropdown-menu.tsx: não achei a classe base do DropdownMenuItem (a que começa com "group/dropdown-menu-item).',
    ]);
  });

  it("controle plantado: cada diretório isento existe e não é lido; o FieldItem sem o desfazer reprova", () => {
    for (const entry of EXEMPT_DIRS) {
      expect(statSync(join(web, entry.dir)).isDirectory()).toBe(true);
      expect(entry.why.trim()).not.toBe("");
      expect(
        problems(
          new Map([[`${entry.dir}x.tsx`, `"aria-disabled:opacity-50"`]]),
          []
        )
      ).toEqual([]);
    }
    expect(isSorted(EXEMPT_DIRS.map((entry) => entry.dir))).toBe(true);
    const [filterBar, saleMenu] = UNDOS as [Undo, Undo];
    expect(
      undoProblems(
        filterBar,
        "function FieldItem() {\n return 'aria-disabled:pointer-events-auto';\n}\nfunction Outra() { return 'aria-disabled:opacity-100'; }"
      )
    ).toEqual([
      "src/ui/filter-bar.tsx: FieldItem perdeu aria-disabled:opacity-100. o item bloqueado traz o motivo escrito dentro e não esmaece.",
    ]);
    expect(
      undoProblems(
        saleMenu,
        "function ActionItem() { return 'data-disabled:opacity-100'; }"
      )
    ).toHaveLength(1);
  });
});
