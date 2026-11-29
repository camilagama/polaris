import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md "Aviso de resultado": todo aviso de uma frase (`<Alert>` de erro ou atenção com uma só
 * `<AlertDescription>` de texto, sem `<AlertTitle>`) sai do `ResultAlert` (`ui/result-notice.tsx`), que escolhe o ícone pela regra, quebra a frase em
 * qualquer ponto e guarda o espaço dos links. A varredura lê todo `.tsx` de produção de `src/`; o aviso de uma frase
 * escrito à mão fora das peças em `HOME_OF_THE_PIECE` reprova, a menos que o arquivo esteja em `PENDENTES`.
 *
 * `PENDENTES` é a lista exata e ordenada dos arquivos que ainda não migraram, com a quantidade de avisos à mão de cada
 * um e o motivo. Ela só encolhe: o arquivo que migrou, ou cuja conta mudou, reprova até a entrada sair ou baixar.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const HOME_OF_THE_PIECE: readonly string[] = [
  "src/ui/read-error-notice.tsx",
  "src/ui/result-notice.tsx",
];

interface Pending {
  readonly count: number;
  readonly file: string;
  readonly reason: string;
}

const REASON = {
  ASSINATURA: "Assinatura: ainda não migrou",
  DEVICES:
    "Aparelhos (devices-page): a tela é das tarefas da ReadErrorNotice e do carregando",
  ENTRADA:
    "Entrada: o aviso leva `role` próprio, `id` ou `ref` com animação, que a peça não tem",
  ESTOQUE: "Estoque: migra junto com a ReadErrorNotice",
  IMPORT_FILE: "Importar, passo do arquivo: migra com a tela do passo",
  LOJA_ENCERRADA: "Loja encerrada: ainda não migrou",
  NOTE: 'Aviso de contexto com `role="note"` e `id`: a peça não tem `role`',
  SAIR: "Sair do aparelho: ainda não migrou",
  SEUS_DADOS: "Seus dados (exportação): ainda não migrou",
  VENDAS: "Vendas: ainda não migrou",
} as const;

export const PENDENTES: readonly Pending[] = [
  {
    count: 1,
    file: "src/catalog/product-import/import-file-step.tsx",
    reason: REASON.IMPORT_FILE,
  },
  {
    count: 1,
    file: "src/data-export/data-export-cards.tsx",
    reason: REASON.SEUS_DADOS,
  },
  {
    count: 1,
    file: "src/data-export/data-export-list.tsx",
    reason: REASON.SEUS_DADOS,
  },
  {
    count: 2,
    file: "src/inventory/inventory-page.tsx",
    reason: REASON.ESTOQUE,
  },
  {
    count: 1,
    file: "src/inventory/stock-command-panel.tsx",
    reason: REASON.NOTE,
  },
  {
    count: 2,
    file: "src/inventory/stock-panel-fields.tsx",
    reason: REASON.ESTOQUE,
  },
  { count: 2, file: "src/legal/legal-page.tsx", reason: REASON.NOTE },
  { count: 2, file: "src/offline/logout-dialog.tsx", reason: REASON.SAIR },
  {
    count: 3,
    file: "src/offline/runtime/devices-page.tsx",
    reason: REASON.DEVICES,
  },
  {
    count: 1,
    file: "src/organization/closed-queue-section.tsx",
    reason: REASON.LOJA_ENCERRADA,
  },
  {
    count: 2,
    file: "src/organization/closed-store-page.tsx",
    reason: REASON.LOJA_ENCERRADA,
  },
  {
    count: 1,
    file: "src/sales/operation-failure-notice.tsx",
    reason: REASON.VENDAS,
  },
  {
    count: 3,
    file: "src/sales/sale-customer-panel.tsx",
    reason: REASON.VENDAS,
  },
  { count: 1, file: "src/sales/sale-detail-page.tsx", reason: REASON.VENDAS },
  { count: 1, file: "src/sales/sale-history-page.tsx", reason: REASON.VENDAS },
  { count: 1, file: "src/sales/sale-notice-region.tsx", reason: REASON.VENDAS },
  { count: 1, file: "src/sales/sale-summary-panel.tsx", reason: REASON.VENDAS },
  { count: 1, file: "src/sign-in/entry-ui.tsx", reason: REASON.ENTRADA },
  { count: 1, file: "src/sign-in/sign-in-page.tsx", reason: REASON.ENTRADA },
  {
    count: 1,
    file: "src/subscription/subscription-page.tsx",
    reason: REASON.ASSINATURA,
  },
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const OPEN = /<Alert(?=[\s>/])|<\/Alert>/g;
const TITLE = /<AlertTitle(?=[\s>/])/;
const DESCRIPTIONS = /<AlertDescription(?=[\s>/])/g;
const DESCRIPTION_OPEN = /<AlertDescription(?=[\s>/])/;
const DESCRIPTION_CLOSE = "</AlertDescription>";
const ICON_VARIANT =
  /\bvariant=(?:"(?:warning|destructive)"|\{[^}]*["'](?:warning|destructive)["'])/;

/** Comments become spaces (newlines stay), so a commented `<Alert` is not read. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

interface AlertNode {
  content: string;
  tag: string;
}

/** Every `<Alert>…</Alert>` with its opening tag and contents, the nested ones counted inside the outer one. */
function alertNodes(source: string): AlertNode[] {
  const text = blankComments(source);
  const nodes: AlertNode[] = [];
  const stack: { from: number; tag: string }[] = [];
  for (const match of text.matchAll(OPEN)) {
    if (match[0] === "</Alert>") {
      const open = stack.pop();
      if (open) {
        nodes.push({
          content: text.slice(open.from, match.index),
          tag: open.tag,
        });
      }
    } else {
      const end = jsxTagEnd(text, match.index + match[0].length);
      if (text[end - 1] !== "/") {
        stack.push({ from: end + 1, tag: text.slice(match.index, end + 1) });
      }
    }
  }
  return nodes;
}

/** The description holds only text and expressions: no link, list or button inside it, whatever attributes it has. */
function hasPlainDescription(content: string): boolean {
  const open = DESCRIPTION_OPEN.exec(content);
  if (!open) {
    return false;
  }
  const bodyStart = jsxTagEnd(content, open.index + open[0].length) + 1;
  const close = content.indexOf(DESCRIPTION_CLOSE, bodyStart);
  return close !== -1 && !content.slice(bodyStart, close).includes("<");
}

/**
 * How many one-sentence alerts a source writes by hand: a warning or an error with one `<AlertDescription>` (any
 * attributes) that holds only text and expressions, and no `<AlertTitle>`. The variant is read from its literals. A description with a link, a list or a button inside
 * (`<LimitHelp`, `<ul`) is more than a sentence and stays outside the rule.
 */
export function handWrittenNotices(source: string): number {
  return alertNodes(source).filter(
    ({ content, tag }) =>
      ICON_VARIANT.test(tag) &&
      !TITLE.test(content) &&
      (content.match(DESCRIPTIONS)?.length ?? 0) === 1 &&
      hasPlainDescription(content)
  ).length;
}

interface Entry {
  file: string;
  text: string;
}

/** What is wrong between the rule, the closed list and the files. */
export function noticeProblems(
  pending: readonly Pending[],
  entries: readonly Entry[]
): string[] {
  const counts = new Map(
    entries
      .filter((entry) => !HOME_OF_THE_PIECE.includes(entry.file))
      .map((entry) => [entry.file, handWrittenNotices(entry.text)] as const)
  );
  const listed = new Map(pending.map((item) => [item.file, item.count]));
  const problems: string[] = [];
  for (const [file, count] of counts) {
    if (count > 0 && !listed.has(file)) {
      problems.push(
        `${file}: ${count} aviso(s) de uma frase à mão; use o ResultAlert de ui/result-notice.tsx`
      );
    }
  }
  for (const item of pending) {
    const count = counts.get(item.file);
    if (count === undefined) {
      problems.push(`${item.file}: entrada de PENDENTES sem arquivo`);
    } else if (count !== item.count) {
      problems.push(
        `${item.file}: PENDENTES diz ${item.count} aviso(s) à mão e o arquivo tem ${count}; acerte a entrada (tire-a quando chegar a 0)`
      );
    }
    if (item.reason.trim() === "") {
      problems.push(`${item.file}: entrada de PENDENTES sem motivo`);
    }
  }
  const files = pending.map((item) => item.file);
  if (
    !files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
  ) {
    problems.push("PENDENTES fora de ordem ou com repetição");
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

describe("aviso de resultado (ResultAlert)", () => {
  it("os arquivos de src/ usam a peça e PENDENTES é exata", () => {
    expect(noticeProblems(PENDENTES, sources)).toEqual([]);
  });

  it("as peças existem", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/ui/result-notice.tsx")).toBe(true);
  });
});

describe("controle plantado do ResultAlert", () => {
  const one = `<Alert variant="destructive"><CircleAlertIcon aria-hidden="true" /><AlertDescription>Falhou.</AlertDescription></Alert>`;
  const entry = (text: string, file = "src/a.tsx"): Entry[] => [{ file, text }];
  const pending = (count: number): Pending[] => [
    { count, file: "src/a.tsx", reason: "ainda não migrou" },
  ];

  it("reprova o arquivo novo que escreve o aviso de uma frase à mão", () => {
    expect(noticeProblems([], entry(one))).toHaveLength(1);
  });

  it("lê o aviso com atributos, ref e `>` dentro de aspas", () => {
    const text = `<Alert className="has-[>svg]:gap-2" ref={ref} tabIndex={-1} variant="warning"><AlertDescription>x</AlertDescription></Alert>`;
    expect(handWrittenNotices(text)).toBe(1);
  });

  it("conta cada aviso do arquivo", () => {
    expect(handWrittenNotices(`${one}\n${one}`)).toBe(2);
    expect(noticeProblems(pending(1), entry(`${one}\n${one}`))).toHaveLength(1);
  });

  it("não conta o aviso com título, com duas descrições nem o comentado", () => {
    expect(
      handWrittenNotices(
        "<Alert><AlertTitle>t</AlertTitle><AlertDescription>x</AlertDescription></Alert>"
      )
    ).toBe(0);
    expect(
      handWrittenNotices(
        "<Alert><AlertDescription>a</AlertDescription><AlertDescription>b</AlertDescription></Alert>"
      )
    ).toBe(0);
    expect(handWrittenNotices(`// ${one}\n/* ${one} */`)).toBe(0);
  });

  it("não deixa o aviso aninhado esconder o de fora", () => {
    const outer = `<Alert variant="warning"><AlertDescription><Alert variant="warning"><AlertDescription>b</AlertDescription></Alert></AlertDescription></Alert>`;
    expect(handWrittenNotices(outer)).toBe(1);
  });

  it("conta a descrição de texto com atributos e a expressão sozinha", () => {
    expect(
      handWrittenNotices(
        `<Alert role="note" variant="warning"><Icon aria-hidden="true" /><AlertDescription className="a has-[>svg]:b">{TEXT}</AlertDescription></Alert>`
      )
    ).toBe(1);
  });

  it("não conta a descrição com botão, lista ou link dentro", () => {
    for (const inside of [
      "<Button>a</Button>",
      "<ul><li>a</li></ul>",
      "<LimitHelp help={h} />",
    ]) {
      expect(
        handWrittenNotices(
          `<Alert variant="warning"><AlertDescription>x${inside}</AlertDescription></Alert>`
        )
      ).toBe(0);
    }
  });

  it("não conta o aviso neutro e lê o variant em expressão com literal", () => {
    expect(
      handWrittenNotices(
        "<Alert><AlertDescription>x</AlertDescription></Alert>"
      )
    ).toBe(0);
    expect(
      handWrittenNotices(
        `<Alert variant={over ? "warning" : "default"}><AlertDescription>x</AlertDescription></Alert>`
      )
    ).toBe(1);
  });

  it("não lê os arquivos de teste", () => {
    expect(TEST_FILE.test("a.test.tsx")).toBe(true);
    expect(TEST_FILE.test("a.tsx")).toBe(false);
  });

  it("aceita o ResultAlert e as peças", () => {
    expect(
      noticeProblems([], entry(`<ResultAlert tone="error">x</ResultAlert>`))
    ).toEqual([]);
    expect(noticeProblems([], entry(one, "src/ui/result-notice.tsx"))).toEqual(
      []
    );
  });

  it("reprova a entrada que migrou, a sem arquivo e a sem motivo", () => {
    expect(
      noticeProblems(
        pending(1),
        entry(`<ResultAlert tone="error">x</ResultAlert>`)
      )
    ).toHaveLength(1);
    expect(noticeProblems(pending(1), [])).toHaveLength(1);
    expect(
      noticeProblems([{ count: 1, file: "src/a.tsx", reason: " " }], entry(one))
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const two = [
      { file: "src/a.tsx", text: one },
      { file: "src/b.tsx", text: one },
    ];
    const item = (file: string) => ({ count: 1, file, reason: "x" });
    expect(
      noticeProblems([item("src/b.tsx"), item("src/a.tsx")], two)
    ).toHaveLength(1);
    expect(
      noticeProblems(
        [item("src/a.tsx"), item("src/a.tsx"), item("src/b.tsx")],
        two
      )
    ).toHaveLength(1);
  });

  it("aceita a lista exata", () => {
    expect(noticeProblems(pending(1), entry(one))).toEqual([]);
  });
});
