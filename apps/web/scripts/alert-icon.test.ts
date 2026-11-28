import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md "Ícone do aviso (Alert)": every `<Alert variant="warning|destructive">` has an `aria-hidden` icon before
 * the text, and an error (`destructive`) never wears the triangle: it is the circle (`CircleAlertIcon`). The rule
 * reads the `.tsx` of `src/` (tests excluded) and each fault has a control case planted in `alertIconFaults`.
 *
 * `PENDING` is the closed list of the files whose alerts are not migrated yet; the screens that migrate take their
 * entry off. An entry that no longer has a fault, or whose file is gone, fails too, so the list never outlives the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDING: readonly string[] = [
  "src/catalog/product-media-panel.tsx",
  "src/catalog/product-variant-parts.tsx",
  "src/catalog/product-variants-form.tsx",
  "src/catalog/product-variants-panel.tsx",
  "src/catalog/public-catalog-page.tsx",
  "src/data-export/data-export-cards.tsx",
  "src/data-export/data-export-list.tsx",
  "src/inventory/inventory-page.tsx",
  "src/inventory/stock-command-panel.tsx",
  "src/inventory/stock-panel-fields.tsx",
  "src/offline/logout-dialog.tsx",
  "src/organization/close-store-section.tsx",
  "src/organization/closed-queue-section.tsx",
  "src/organization/closed-refresh-notice.tsx",
  "src/organization/closed-store-page.tsx",
  "src/sales/operation-failure-notice.tsx",
  "src/sales/sale-customer-panel.tsx",
  "src/sales/sale-detail-page.tsx",
  "src/sales/sale-draft-bar.tsx",
  "src/sales/sale-fields.tsx",
  "src/sales/sale-history-page.tsx",
  "src/sales/sale-notice-region.tsx",
  "src/subscription/subscription-page.tsx",
  "src/subscription/subscription-parts.tsx",
];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const ALERT_OPEN = /<Alert(?=[\s>/])/g;
const ALERT_CLOSE = /<\/Alert>/g;
const ICON_TAG = /<(?:[A-Z]\w*)?Icon(?=[\s/>])/g;
const TEXT_PART = /<Alert(?:Title|Description)(?=[\s>/])/;
const VARIANT_LITERAL = /\bvariant="([^"]*)"/;
const VARIANT_EXPRESSION = /\bvariant=\{([\s\S]*)\}/;
const QUOTED = /"([^"\n]*)"|'([^'\n]*)'/g;
const WITH_ICON_REQUIRED = new Set(["warning", "destructive"]);
const TRIANGLE = "TriangleAlertIcon";

/** Comments become spaces (newlines stay), so a commented `<Alert` is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

interface Opening {
  end: number;
  selfClosing: boolean;
}

/** The end of the opening tag that starts at `from` (after the name): `>` outside braces and strings. */
function openingTagEnd(text: string, from: number): Opening | null {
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
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
    } else if (char === ">" && depth === 0) {
      return { end: i, selfClosing: text[i - 1] === "/" };
    }
  }
  return null;
}

interface AlertNode {
  content: string;
  end: number;
  line: number;
  start: number;
  tag: string;
}

/** Every `<Alert>` of a source with its opening tag and its content (nested alerts cut out of it). */
function alertNodes(source: string): AlertNode[] {
  const text = blankComments(source);
  const opens = [...text.matchAll(ALERT_OPEN)].flatMap((match) => {
    const opening = openingTagEnd(text, match.index + "<Alert".length);
    return opening ? [{ at: match.index, ...opening }] : [];
  });
  const closes = [...text.matchAll(ALERT_CLOSE)].map((match) => match.index);
  const events = [
    ...opens.map((open) => ({ at: open.at, kind: "open" as const, open })),
    ...closes.map((at) => ({ at, kind: "close" as const, open: undefined })),
  ].sort((a, b) => a.at - b.at);

  const nodes: AlertNode[] = [];
  const stack: { at: number; end: number }[] = [];
  for (const event of events) {
    if (event.kind === "open" && event.open) {
      const { at, end, selfClosing } = event.open;
      if (selfClosing) {
        nodes.push({
          content: "",
          end: end + 1,
          line: text.slice(0, at).split("\n").length,
          start: at,
          tag: text.slice(at, end + 1),
        });
      } else {
        stack.push({ at, end });
      }
    } else {
      const open = stack.pop();
      if (open) {
        nodes.push({
          content: text.slice(open.end + 1, event.at),
          end: event.at + "</Alert>".length,
          line: text.slice(0, open.at).split("\n").length,
          start: open.at,
          tag: text.slice(open.at, open.end + 1),
        });
      }
    }
  }
  return nodes
    .map((node) => ({
      ...node,
      content: nodes
        .filter(
          (inner) =>
            inner !== node && inner.start > node.start && inner.end < node.end
        )
        .reduce(
          (content, inner) =>
            content.replace(text.slice(inner.start, inner.end), ""),
          node.content
        ),
    }))
    .sort((a, b) => a.start - b.start);
}

/** The variants a tag can take: the literal, or every string of a `variant={…}` expression. */
function variantsOf(tag: string): string[] {
  const literal = VARIANT_LITERAL.exec(tag);
  if (literal) {
    return [literal[1] ?? ""];
  }
  const expression = VARIANT_EXPRESSION.exec(tag);
  if (!expression) {
    return ["default"];
  }
  const found = [...(expression[1] ?? "").matchAll(QUOTED)].map(
    (match) => match[1] ?? match[2] ?? ""
  );
  return found.length > 0 ? found : ["expression"];
}

/** The faults of one source: an alert of error or warning without the icon, and an error with the triangle. */
export function alertIconFaults(source: string): string[] {
  const faults: string[] = [];
  for (const node of alertNodes(source)) {
    const variants = variantsOf(node.tag);
    const needsIcon =
      variants.includes("expression") ||
      variants.some((variant) => WITH_ICON_REQUIRED.has(variant));
    if (!needsIcon) {
      continue;
    }
    const label = `<Alert> da linha ${node.line}`;
    const icons = [...node.content.matchAll(ICON_TAG)];
    const firstText =
      TEXT_PART.exec(node.content)?.index ?? node.content.length;
    const before = icons.filter((icon) => icon.index < firstText);
    if (before.length === 0) {
      faults.push(
        `${label} (${variants.join("|")}) não tem ícone antes do texto: CircleAlertIcon no erro, TriangleAlertIcon ou CloudOffIcon na atenção`
      );
      continue;
    }
    for (const icon of before) {
      const tag = openingTagEnd(node.content, icon.index + icon[0].length);
      const attrs = tag ? node.content.slice(icon.index, tag.end) : "";
      if (!attrs.includes("aria-hidden")) {
        faults.push(`${label}: o ícone precisa de aria-hidden`);
      }
      if (
        attrs.startsWith(`<${TRIANGLE}`) &&
        variants.length === 1 &&
        variants[0] === "destructive"
      ) {
        faults.push(
          `${label}: erro (destructive) com ${TRIANGLE}; o erro leva CircleAlertIcon`
        );
      }
    }
  }
  return faults;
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

const faulty = sources
  .map((source) => ({
    faults: alertIconFaults(source.text),
    file: source.file,
  }))
  .filter((entry) => entry.faults.length > 0);

describe("ícone do aviso (Alert)", () => {
  it("os arquivos fora de PENDING não têm aviso de erro ou atenção sem ícone", () => {
    const pending = new Set(PENDING);
    const unlisted = faulty
      .filter((entry) => !pending.has(entry.file))
      .map((entry) => `${entry.file}: ${entry.faults.join("; ")}`);
    expect(unlisted).toEqual([]);
  });

  it("PENDING é exata: sem entrada de arquivo que não existe ou que já cumpre a regra", () => {
    const withFault = new Set(faulty.map((entry) => entry.file));
    const known = new Set(sources.map((source) => source.file));
    const stale = PENDING.filter(
      (file) => !(known.has(file) && withFault.has(file))
    );
    expect(stale).toEqual([]);
    expect([...PENDING]).toEqual([...PENDING].sort());
    expect(new Set(PENDING).size).toBe(PENDING.length);
  });
});

describe("controle plantado da regra do ícone do aviso", () => {
  const icon = (name: string) => `<${name} aria-hidden="true" />`;

  it("reprova o erro sem ícone", () => {
    expect(
      alertIconFaults(
        `<Alert variant="destructive"><AlertDescription>Falhou.</AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova a atenção sem ícone, também com atributos antes do variant", () => {
    expect(
      alertIconFaults(
        `<Alert className="mb-4" id="x" variant="warning">\n<AlertTitle>Atenção</AlertTitle></Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o erro com o triângulo", () => {
    const faults = alertIconFaults(
      `<Alert variant="destructive">${icon("TriangleAlertIcon")}<AlertDescription>Falhou.</AlertDescription></Alert>`
    );
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain("CircleAlertIcon");
  });

  it("reprova o ícone sem aria-hidden", () => {
    expect(
      alertIconFaults(
        `<Alert variant="warning"><CloudOffIcon /><AlertDescription>Sem conexão.</AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o ícone que vem depois do texto", () => {
    expect(
      alertIconFaults(
        `<Alert variant="warning"><AlertDescription>Texto.</AlertDescription>${icon("TriangleAlertIcon")}</Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o variant em expressão sem ícone", () => {
    expect(
      alertIconFaults(
        `<Alert variant={over ? "warning" : "default"}><AlertDescription>x</AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o aviso que só tem ícone de um aviso aninhado", () => {
    expect(
      alertIconFaults(
        `<Alert variant="warning"><AlertDescription><Alert variant="destructive">${icon("CircleAlertIcon")}<AlertDescription>a</AlertDescription></Alert></AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o aviso autofechado e o que está num comentário não conta", () => {
    expect(alertIconFaults(`<Alert variant="destructive" />`)).toHaveLength(1);
    expect(
      alertIconFaults(
        `// <Alert variant="destructive"><AlertDescription>x</AlertDescription></Alert>\n/* <Alert variant="warning" /> */`
      )
    ).toEqual([]);
  });

  it("aceita o que a regra pede", () => {
    expect(
      alertIconFaults(
        `<Alert variant="destructive">${icon("CircleAlertIcon")}<AlertDescription>a</AlertDescription></Alert>
<Alert variant="warning">${icon("TriangleAlertIcon")}<AlertTitle>b</AlertTitle></Alert>
<Alert variant="warning"><CloudOffIcon aria-hidden="true" className="size-4" /><AlertTitle>c</AlertTitle></Alert>
<Alert variant="warning" onClick={() => go(a > b)}><Icon aria-hidden="true" /><AlertTitle>d</AlertTitle></Alert>
<Alert><AlertDescription>neutro, sem ícone</AlertDescription></Alert>
<Alert variant="default"><AlertDescription>neutro</AlertDescription></Alert>
<Alert><CircleCheckIcon aria-hidden="true" /><AlertDescription>sucesso</AlertDescription></Alert>`
      )
    ).toEqual([]);
  });
});
