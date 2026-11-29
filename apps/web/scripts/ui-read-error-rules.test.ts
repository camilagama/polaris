import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md "Tentar novamente é o RetryButton": the notice of a failed read is the `ReadErrorNotice`
 * (`src/ui/read-error-notice.tsx`), not an `<Alert>` that carries a `<RetryButton` written by hand. The rule reads the
 * `.tsx` of `src/` (tests excluded) and a control case is planted for each way to break it.
 *
 * `PENDING` is the closed list of the files that still write the notice by hand, each with why it has not moved; a
 * screen that migrates takes its entry off. An entry whose file no longer writes the block, or is gone, fails too, so
 * the list only shrinks and never outlives the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");
const PIECE = "src/ui/read-error-notice.tsx";

export const PENDING: readonly { file: string; reason: string }[] = [
  {
    file: "src/app-shell/read-wait.tsx",
    reason: "2ª parte: a espera de leitura leva título",
  },
  {
    file: "src/catalog/products-page-parts.tsx",
    reason: "t2261: LoadErrorNotice e o aviso da lista, na 2ª parte",
  },
  {
    file: "src/expenses/expense-fields.tsx",
    reason: "t2261: LoadError de Despesas, com disabled={busy}",
  },
  {
    file: "src/home/home-parts.tsx",
    reason: "2ª parte: o BlockError do Início leva título",
  },
  {
    file: "src/inventory/inventory-page.tsx",
    reason:
      "PR 1882: avisos de erro e de atenção do Estoque (tone warning na 2ª parte)",
  },
  {
    file: "src/organization/closed-store-page.tsx",
    reason: 'PR 1885: aviso da Loja encerrada, com role="alert" e sem ícone',
  },
  {
    file: "src/sales/sale-customer-panel.tsx",
    reason: "2ª parte: aviso do cliente da venda",
  },
  {
    file: "src/sales/sale-detail-page.tsx",
    reason: "PR 1884: aviso do Detalhe da venda",
  },
  {
    file: "src/sales/sale-fields.tsx",
    reason: "2ª parte: aviso dos campos da venda",
  },
  {
    file: "src/sales/sale-history-page.tsx",
    reason:
      "PR 1884: avisos de erro e de atenção do Histórico (tone warning na 2ª parte)",
  },
  {
    file: "src/subscription/subscription-parts.tsx",
    reason:
      "2ª parte: recusa da Assinatura, com a ação só quando há nova tentativa",
  },
  {
    file: "src/ui-gallery/ui-gallery.tsx",
    reason:
      "2ª parte: amostra do Alert com título e RetryButton; decidir se fica ou vira a peça",
  },
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const ALERT_OPEN = /<Alert(?=[\s>/])/g;
const ALERT_CLOSE = /<\/Alert>/g;
const RETRY_BUTTON = /<RetryButton(?=[\s>/])/;

/** Comments become spaces (newlines stay), so a commented block is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

/** Whether the opening tag that starts at `from` is self-closing: the `>` outside braces and strings is preceded by `/`. */
function isSelfClosing(text: string, from: number): boolean {
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === "\\") {
        i += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
    } else if (char === ">" && depth === 0) {
      return text[i - 1] === "/";
    }
  }
  return false;
}

/** The lines of the `<Alert>` whose content carries a `<RetryButton`: the block of a failed read written by hand. */
export function handwrittenReadErrors(source: string): number[] {
  const text = blankComments(source);
  const events = [
    ...[...text.matchAll(ALERT_OPEN)]
      .filter((match) => !isSelfClosing(text, match.index + "<Alert".length))
      .map((match) => ({ at: match.index, open: true })),
    ...[...text.matchAll(ALERT_CLOSE)].map((match) => ({
      at: match.index,
      open: false,
    })),
  ].sort((a, b) => a.at - b.at);
  const lines: number[] = [];
  const stack: number[] = [];
  for (const event of events) {
    if (event.open) {
      stack.push(event.at);
      continue;
    }
    const start = stack.pop();
    if (start !== undefined && RETRY_BUTTON.test(text.slice(start, event.at))) {
      lines.push(text.slice(0, start).split("\n").length);
    }
  }
  return lines.sort((a, b) => a - b);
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

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

/** What is wrong between the closed list and the files: a hand-written block off the list, an entry with none, a missing file, order, repeats and an empty reason. */
export function pendingProblems(
  pending: readonly { file: string; reason: string }[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(pending.map((entry) => entry.file));
  const faulty = entries.filter(
    (entry) =>
      entry.file !== PIECE && handwrittenReadErrors(entry.text).length > 0
  );
  const withBlock = new Set(faulty.map((entry) => entry.file));
  const known = new Set(entries.map((entry) => entry.file));
  const files = pending.map((entry) => entry.file);
  return [
    ...faulty
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: <Alert> com <RetryButton escrito à mão (linha ${handwrittenReadErrors(entry.text).join(", ")}); use o ReadErrorNotice de ui/read-error-notice.tsx`
      ),
    ...files
      .filter((file) => !(known.has(file) && withBlock.has(file)))
      .map(
        (file) =>
          `${file}: entrada de PENDING sem arquivo ou sem o aviso escrito à mão; tire-a da lista`
      ),
    ...pending
      .filter((entry) => entry.reason.trim() === "")
      .map((entry) => `${entry.file}: entrada de PENDING sem o motivo`),
    ...(files.every(
      (file, index) => index === 0 || (files[index - 1] ?? "") < file
    )
      ? []
      : ["PENDING fora de ordem ou com repetição"]),
  ];
}

describe("aviso de erro de leitura (ReadErrorNotice)", () => {
  it("nenhum arquivo de src/ escreve o aviso à mão fora de PENDING, e PENDING é exata", () => {
    expect(pendingProblems(PENDING, sources)).toEqual([]);
  });

  it("a peça existe e junta o Alert e o RetryButton", () => {
    const piece = sources.find((entry) => entry.file === PIECE);
    expect(piece?.text).toContain("<RetryButton");
    expect(piece?.text).toContain("<Alert");
  });
});

describe("controle plantado da lista PENDING", () => {
  const block = `<Alert variant="destructive"><CircleAlertIcon aria-hidden="true" /><AlertDescription className="grid justify-items-start gap-2">{x}<RetryButton onClick={retry} /></AlertDescription></Alert>`;
  const clean = "<ReadErrorNotice message={x} onRetry={retry} />";
  const entry = (file: string) => ({ file, reason: "t2261" });

  it("reprova o arquivo novo que escreve o bloco à mão", () => {
    expect(
      pendingProblems([], [{ file: "src/a/novo.tsx", text: block }])
    ).toHaveLength(1);
  });

  it("reprova o bloco à mão com atributos antes do variant, em várias linhas e com o botão condicional", () => {
    const text = `<Alert\n  className="mb-2"\n  variant="warning"\n>\n<AlertDescription>\n{ask ? <RetryButton onClick={go} /> : null}\n</AlertDescription>\n</Alert>`;
    expect(handwrittenReadErrors(text)).toEqual([1]);
  });

  it("reprova o bloco da peça escrito de novo fora dela", () => {
    expect(
      pendingProblems([], [{ file: "src/ui/outra-peca.tsx", text: block }])
    ).toHaveLength(1);
  });

  it("não reprova a peça nem a chamada da peça", () => {
    expect(
      pendingProblems(
        [],
        [
          { file: PIECE, text: block },
          { file: "src/a/b.tsx", text: clean },
        ]
      )
    ).toEqual([]);
  });

  it("não reprova o botão fora de um Alert nem o bloco num comentário", () => {
    expect(handwrittenReadErrors("<RetryButton onClick={go} />")).toEqual([]);
    expect(
      handwrittenReadErrors(
        "// <Alert><AlertDescription><RetryButton /></AlertDescription></Alert>\n/* <Alert><RetryButton /></Alert> */"
      )
    ).toEqual([]);
  });

  it("o Alert autofechado não abre bloco: o botão depois dele só conta no Alert que o contém", () => {
    expect(
      handwrittenReadErrors(
        `<Alert variant="warning" /><Alert><AlertDescription><RetryButton /></AlertDescription></Alert>`
      )
    ).toEqual([1]);
    expect(
      handwrittenReadErrors(
        `<Alert variant="warning" /><RetryButton onClick={go} />`
      )
    ).toEqual([]);
  });

  it("reprova o Alert de dentro de outro, e o AlertDescription não conta como Alert", () => {
    expect(
      handwrittenReadErrors(
        "<Alert><AlertDescription><Alert><AlertDescription><RetryButton /></AlertDescription></Alert></AlertDescription></Alert>"
      )
    ).toEqual([1, 1]);
    expect(
      handwrittenReadErrors(
        "<AlertDescription><RetryButton /></AlertDescription>"
      )
    ).toEqual([]);
  });

  it("não reprova o Alert sem o botão", () => {
    expect(
      handwrittenReadErrors(
        `<Alert variant="destructive"><AlertDescription>x</AlertDescription></Alert>`
      )
    ).toEqual([]);
  });

  it("reprova a entrada de um arquivo que já migrou", () => {
    expect(
      pendingProblems([entry("a.tsx")], [{ file: "a.tsx", text: clean }])
    ).toHaveLength(1);
  });

  it("reprova a entrada de um arquivo que não existe mais", () => {
    expect(pendingProblems([entry("gone.tsx")], [])).toHaveLength(1);
  });

  it("reprova a entrada sem motivo", () => {
    expect(
      pendingProblems(
        [{ file: "a.tsx", reason: " " }],
        [{ file: "a.tsx", text: block }]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const entries = [
      { file: "a.tsx", text: block },
      { file: "b.tsx", text: block },
    ];
    expect(
      pendingProblems([entry("b.tsx"), entry("a.tsx")], entries)
    ).toHaveLength(1);
    expect(
      pendingProblems([entry("a.tsx"), entry("a.tsx"), entry("b.tsx")], entries)
    ).toHaveLength(1);
  });

  it("aceita a lista exata", () => {
    expect(
      pendingProblems([entry("a.tsx")], [{ file: "a.tsx", text: block }])
    ).toEqual([]);
  });
});
