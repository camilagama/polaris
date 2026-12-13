import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { braceRanges } from "./jsx-tag-end";

/**
 * DESIGN.md "Ícone do aviso (Alert)": every `<Alert variant="warning|destructive">` has an `aria-hidden` icon before
 * the text, and an error (`destructive`) never wears the triangle: it is the circle (`CircleAlertIcon`). When the
 * variant is an expression that can give `destructive`, the icon is chosen by the same condition (the circle on the
 * error branch). The neutral alert (no variant, or `default`) only informs and has no leading icon; the success
 * alert is the neutral one with `CircleCheckIcon`. The rule reads the `.tsx` of `src/` (tests excluded) and each
 * fault has a control case planted in `alertIconFaults`.
 *
 * Limits: an icon that is a variable (`<Icon />`) is not resolved, and neither is a `variant` without a quoted string
 * (`variant={TONE[tone]}`): the icon counts as an icon, its shape is not checked. For an expression that can give
 * `destructive`, the rule reads that the triangle and the circle sit in the same `{…}`, not which branch has which: an
 * icon chosen in two separate `{…}` (one for each branch) fails even when it is right, which errs to the safe side and
 * stays. A brace inside a string or a template does not open a `{…}`, and the text of a JSX element inside one
 * (`d'água`) is text (`braceRanges`, in `jsx-tag-end.ts`). An alert whose variant is `"default"` on one branch and `"warning"` on the other is read as a warning one.
 *
 * `PENDING` is the closed list of the files whose alerts are not migrated yet; the screens that migrate take their
 * entry off. An entry that no longer has a fault, or whose file is gone, fails too, so the list never outlives the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDING: readonly string[] = [];

/**
 * The only files of `src/` that write `CloudOffIcon`: the piece that draws the connection notice
 * (`ResultAlert tone="offline"`), the two screens of the offline runtime that are not an `Alert`, and the gallery, which
 * shows the icon in a `Badge` and in an `Empty`. A connection notice anywhere else passes through the piece.
 */
export const CLOUD_OFF_FILES: readonly string[] = [
  "src/offline/runtime/offline-access-expired.tsx",
  "src/offline/runtime/sync-status.tsx",
  "src/ui-gallery/ui-gallery.tsx",
  "src/ui/result-notice.tsx",
];
const CLOUD_OFF_USE = /CloudOffIcon\b/;

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const ALERT_OPEN = /<Alert(?=[\s>/])/g;
const ALERT_CLOSE = /<\/Alert>/g;
const ICON_TAG = /<(?:[A-Z]\w*)?Icon(?=[\s/>])/g;
const TEXT_PART = /<Alert(?:Title|Description)(?=[\s>/])/;
const VARIANT_LITERAL = /\bvariant="([^"]*)"/;
const VARIANT_EXPRESSION_OPEN = /\bvariant=\{/;
const QUOTED = /"([^"\n]*)"|'([^'\n]*)'/g;
const WITH_ICON_REQUIRED = new Set(["warning", "destructive"]);
const TRIANGLE = "TriangleAlertIcon";
const CIRCLE = "CircleAlertIcon";
const SUCCESS_ICON = "CircleCheckIcon";
const SUCCESS_TAG = new RegExp(`^<${SUCCESS_ICON}(?=[\\s/>])`);
const ARIA_HIDDEN = /\saria-hidden(?:="true"|=\{true\}|(?=[\s/>]))/;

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

/** The text of the `{…}` that starts at `open` (just after the `{`), up to the matching `}` outside strings. */
function balancedExpression(text: string, open: number): string {
  let depth = 1;
  let quote = "";
  for (let i = open; i < text.length; i += 1) {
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
      if (depth === 0) {
        return text.slice(open, i);
      }
    }
  }
  return text.slice(open);
}

/** The variants a tag can take: the literal, or every string of a `variant={…}` expression. */
function variantsOf(tag: string): string[] {
  const literal = VARIANT_LITERAL.exec(tag);
  if (literal) {
    return [literal[1] ?? ""];
  }
  const expression = VARIANT_EXPRESSION_OPEN.exec(tag);
  if (!expression) {
    return ["default"];
  }
  const body = balancedExpression(tag, expression.index + expression[0].length);
  const found = [...body.matchAll(QUOTED)].map(
    (match) => match[1] ?? match[2] ?? ""
  );
  return found.length > 0 ? found : ["expression"];
}

/** Both positions sit in one same `{…}`: the two icons are the branches of one condition. */
const sharesBraces = (ranges: [number, number][], a: number, b: number) =>
  ranges.some(([from, to]) => a > from && a < to && b > from && b < to);

const isNeutral = (variants: string[]) =>
  variants.every((variant) => variant === "default");

const mayBeDestructive = (variants: string[]) =>
  variants.includes("destructive");

/** The icon tags of an alert that come before its first text part: the icon of the alert itself. */
function leadingIcons(node: AlertNode) {
  const firstText = TEXT_PART.exec(node.content)?.index ?? node.content.length;
  return [...node.content.matchAll(ICON_TAG)]
    .filter((icon) => icon.index < firstText)
    .map((icon) => {
      const tag = openingTagEnd(node.content, icon.index + icon[0].length);
      return {
        attrs: tag ? node.content.slice(icon.index, tag.end) : "",
        index: icon.index,
      };
    });
}

/** The faults of one source: an alert of error or warning without the icon, an error with the triangle, a neutral one with an icon. */
export function alertIconFaults(source: string): string[] {
  const faults: string[] = [];
  for (const node of alertNodes(source)) {
    const variants = variantsOf(node.tag);
    const label = `<Alert> da linha ${node.line}`;
    const before = leadingIcons(node);
    if (isNeutral(variants)) {
      for (const icon of before) {
        if (!SUCCESS_TAG.test(icon.attrs)) {
          faults.push(
            `${label}: o aviso neutro só informa e não leva ícone (o de sucesso leva ${SUCCESS_ICON})`
          );
        } else if (!ARIA_HIDDEN.test(icon.attrs)) {
          faults.push(`${label}: o ícone precisa de aria-hidden`);
        }
      }
      continue;
    }
    const needsIcon =
      variants.includes("expression") ||
      variants.some((variant) => WITH_ICON_REQUIRED.has(variant));
    if (!needsIcon) {
      continue;
    }
    if (before.length === 0) {
      faults.push(
        `${label} (${variants.join("|")}) não tem ícone antes do texto: CircleAlertIcon no erro, TriangleAlertIcon ou CloudOffIcon na atenção`
      );
      continue;
    }
    const ranges = braceRanges(node.content);
    for (const icon of before) {
      if (!ARIA_HIDDEN.test(icon.attrs)) {
        faults.push(`${label}: o ícone precisa de aria-hidden`);
      }
      if (
        !(icon.attrs.startsWith(`<${TRIANGLE}`) && mayBeDestructive(variants))
      ) {
        continue;
      }
      const sameCondition =
        variants.length > 1 &&
        before.some(
          (other) =>
            other.attrs.startsWith(`<${CIRCLE}`) &&
            sharesBraces(ranges, icon.index, other.index)
        );
      if (!sameCondition) {
        faults.push(
          `${label}: erro (destructive) com ${TRIANGLE}; o erro leva ${CIRCLE}, escolhido pela mesma condição do variant quando ele é uma expressão`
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

/** What is wrong between the closed list and the files: faulty files off the list, entries without a fault or without a file, order and repeats. */
export function pendingProblems(
  pending: readonly string[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(pending);
  const faulty = entries.filter(
    (entry) => alertIconFaults(entry.text).length > 0
  );
  const withFault = new Set(faulty.map((entry) => entry.file));
  const known = new Set(entries.map((entry) => entry.file));
  return [
    ...faulty
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: aviso fora da regra do ícone e fora de PENDING`
      ),
    ...pending
      .filter((file) => !(known.has(file) && withFault.has(file)))
      .map(
        (file) =>
          `${file}: entrada de PENDING sem arquivo ou sem aviso fora da regra`
      ),
    ...(pending.every(
      (file, index) => index === 0 || (pending[index - 1] ?? "") < file
    )
      ? []
      : ["PENDING fora de ordem ou com repetição"]),
  ];
}

/** What is wrong between the closed list of `CloudOffIcon` files and the sources: a use outside the list, an entry without a use, order and repeats. */
export function cloudOffProblems(
  allowed: readonly string[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(allowed);
  const using = new Set(
    entries
      .filter((entry) => CLOUD_OFF_USE.test(blankComments(entry.text)))
      .map((entry) => entry.file)
  );
  return [
    ...[...using]
      .filter((file) => !listed.has(file))
      .map(
        (file) =>
          `${file}: escreve CloudOffIcon; o aviso de conexão é o ResultAlert tone="offline" (ui/result-notice.tsx)`
      ),
    ...allowed
      .filter((file) => !using.has(file))
      .map(
        (file) => `${file}: entrada de CLOUD_OFF_FILES sem uso de CloudOffIcon`
      ),
    ...(allowed.every(
      (file, index) => index === 0 || (allowed[index - 1] ?? "") < file
    )
      ? []
      : ["CLOUD_OFF_FILES fora de ordem ou com repetição"]),
  ];
}

describe("CloudOffIcon só nas peças que o desenham", () => {
  it("os arquivos de src/ que o escrevem são os da lista exata", () => {
    expect(cloudOffProblems(CLOUD_OFF_FILES, sources)).toEqual([]);
  });

  it("reprova o ícone escrito numa tela qualquer, em qualquer arquivo", () => {
    expect(
      cloudOffProblems(CLOUD_OFF_FILES, [
        ...sources,
        {
          file: "src/sales/screen.tsx",
          text: `<Alert variant="warning"><CloudOffIcon aria-hidden="true" /></Alert>`,
        },
      ])
    ).toHaveLength(1);
    expect(
      cloudOffProblems([], [{ file: "a.tsx", text: "<CloudOffIcon />" }])
    ).toHaveLength(1);
  });

  it("não conta o nome num comentário e reprova a entrada sem uso", () => {
    expect(
      cloudOffProblems(["a.tsx"], [{ file: "a.tsx", text: "// CloudOffIcon" }])
    ).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const entries = [
      { file: "a.tsx", text: "<CloudOffIcon />" },
      { file: "b.tsx", text: "<CloudOffIcon />" },
    ];
    expect(cloudOffProblems(["b.tsx", "a.tsx"], entries)).toHaveLength(1);
    expect(cloudOffProblems(["a.tsx", "a.tsx", "b.tsx"], entries)).toHaveLength(
      1
    );
    expect(cloudOffProblems(["a.tsx", "b.tsx"], entries)).toEqual([]);
  });
});

describe("ícone do aviso (Alert)", () => {
  it("os arquivos de src/ cumprem a regra e PENDING é exata", () => {
    expect(pendingProblems(PENDING, sources)).toEqual([]);
  });
});

describe("controle plantado da lista PENDING", () => {
  const faulty = `<Alert variant="destructive"><AlertDescription>x</AlertDescription></Alert>`;
  const clean = `<Alert variant="destructive"><CircleAlertIcon aria-hidden="true" /><AlertDescription>x</AlertDescription></Alert>`;

  it("reprova o arquivo com falha que está fora da lista", () => {
    expect(pendingProblems([], [{ file: "a.tsx", text: faulty }])).toHaveLength(
      1
    );
  });

  it("reprova a entrada de um arquivo que já cumpre a regra", () => {
    expect(
      pendingProblems(["a.tsx"], [{ file: "a.tsx", text: clean }])
    ).toHaveLength(1);
  });

  it("reprova a entrada de um arquivo que não existe mais", () => {
    expect(pendingProblems(["gone.tsx"], [])).toHaveLength(1);
  });

  it("reprova a lista fora de ordem ou com repetição", () => {
    const entries = [
      { file: "a.tsx", text: faulty },
      { file: "b.tsx", text: faulty },
    ];
    expect(pendingProblems(["b.tsx", "a.tsx"], entries)).toHaveLength(1);
    expect(pendingProblems(["a.tsx", "a.tsx", "b.tsx"], entries)).toHaveLength(
      1
    );
  });

  it("aceita a lista exata", () => {
    expect(
      pendingProblems(["a.tsx"], [{ file: "a.tsx", text: faulty }])
    ).toEqual([]);
  });

  it("não lê os arquivos de teste", () => {
    expect(TEST_FILE.test("alert.test.tsx")).toBe(true);
    expect(TEST_FILE.test("alert.tsx")).toBe(false);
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

  it("reprova o aria-hidden falso", () => {
    expect(
      alertIconFaults(
        `<Alert variant="warning"><CloudOffIcon aria-hidden="false" /><AlertDescription>x</AlertDescription></Alert>`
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
<Alert><CircleCheckIcon aria-hidden="true" /><AlertDescription>sucesso</AlertDescription></Alert>
<Alert variant={over ? "destructive" : "warning"}>{over ? <CircleAlertIcon aria-hidden="true" /> : <TriangleAlertIcon aria-hidden="true" />}<AlertDescription>x</AlertDescription></Alert>
<Alert variant="warning" className="a" onClick={() => go("destructive")}>${icon("TriangleAlertIcon")}<AlertDescription>x</AlertDescription></Alert>`
      )
    ).toEqual([]);
  });

  it("aceita o ícone escolhido pela condição quando o texto do ramo tem apóstrofo (d'água)", () => {
    expect(
      alertIconFaults(
        `<Alert variant={over ? "destructive" : "warning"}>{over ? <><CircleAlertIcon aria-hidden="true" /> d'água</> : <TriangleAlertIcon aria-hidden="true" />}<AlertDescription>x</AlertDescription></Alert>`
      )
    ).toEqual([]);
  });

  it("reprova o aviso neutro com ícone, sem variant ou com default", () => {
    const sentence = "<AlertDescription>Só informa.</AlertDescription>";
    for (const tag of [
      "<Alert>",
      '<Alert variant="default">',
      '<Alert className="a">',
    ]) {
      const faults = alertIconFaults(
        `${tag}${icon("InfoIcon")}${sentence}</Alert>`
      );
      expect(faults).toHaveLength(1);
      expect(faults[0]).toContain("neutro");
    }
    expect(
      alertIconFaults(`<Alert>${icon("CircleAlertIcon")}${sentence}</Alert>`)
    ).toHaveLength(1);
  });

  it("aceita o aviso neutro sem ícone, o de sucesso e o ícone de um botão dentro do texto", () => {
    expect(
      alertIconFaults(
        `<Alert><AlertDescription>Só informa.</AlertDescription></Alert>
<Alert><CircleCheckIcon aria-hidden="true" /><AlertDescription>Feito.</AlertDescription></Alert>
<Alert><AlertDescription>Veja <Button>${icon("InfoIcon")}</Button></AlertDescription></Alert>`
      )
    ).toEqual([]);
  });

  it("lê o variant em expressão sem engolir os outros atributos do aviso", () => {
    expect(
      alertIconFaults(
        `<Alert variant={x ? "default" : undefined} className="a" onClick={() => go("warning")}>${icon("InfoIcon")}<AlertDescription>x</AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });
});

describe("controle plantado do variant em expressão", () => {
  const icon = (name: string) => `<${name} aria-hidden="true" />`;
  const text = "<AlertDescription>x</AlertDescription>";

  it("reprova a expressão que pode dar erro com o triângulo fixo", () => {
    const faults = alertIconFaults(
      `<Alert variant={lost ? "warning" : "destructive"}>${icon("TriangleAlertIcon")}${text}</Alert>`
    );
    expect(faults).toHaveLength(1);
    expect(faults[0]).toContain("mesma condição");
  });

  it("reprova o triângulo na condição sem o círculo no ramo de erro", () => {
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>{lost ? ${icon("TriangleAlertIcon")} : null}${text}</Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o círculo fixo ao lado do triângulo condicional", () => {
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>{lost ? ${icon("TriangleAlertIcon")} : null}${icon("CircleAlertIcon")}${text}</Alert>`
      )
    ).toHaveLength(1);
  });

  it("reprova o sucesso sem aria-hidden e o nome que só começa como o do sucesso", () => {
    expect(
      alertIconFaults(
        "<Alert><CircleCheckIcon /><AlertDescription>x</AlertDescription></Alert>"
      )
    ).toHaveLength(1);
    expect(
      alertIconFaults(
        `<Alert>${icon("CircleCheckBigIcon")}<AlertDescription>x</AlertDescription></Alert>`
      )
    ).toHaveLength(1);
  });

  it("aceita o ícone escolhido pela mesma condição", () => {
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>{lost ? ${icon("TriangleAlertIcon")} : ${icon("CircleAlertIcon")}}${text}</Alert>`
      )
    ).toEqual([]);
  });

  it("a chave dentro de aspas ou de crases não desloca o bloco da condição", () => {
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>{lost ? ${icon("TriangleAlertIcon")} : (label("{"), ${icon("CircleAlertIcon")})}${text}</Alert>`
      )
    ).toEqual([]);
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>{lost ? ${icon("TriangleAlertIcon")} : (label(\`}\`), ${icon("CircleAlertIcon")})}${text}</Alert>`
      )
    ).toEqual([]);
  });

  it("o apóstrofo no texto antes do ícone não esconde a condição que vem depois", () => {
    expect(
      alertIconFaults(
        `<Alert variant={lost ? "warning" : "destructive"}>Sem d'água {lost ? ${icon("TriangleAlertIcon")} : ${icon("CircleAlertIcon")}} ' x<AlertDescription>x</AlertDescription></Alert>`
      )
    ).toEqual([]);
  });

  it("aceita a expressão que só dá atenção com o triângulo fixo", () => {
    expect(
      alertIconFaults(
        `<Alert variant={over ? "warning" : "default"}>{over ? ${icon("TriangleAlertIcon")} : null}${text}</Alert>`
      )
    ).toEqual([]);
  });

  it("não resolve o ícone por variável: conta como ícone, sem checar a forma", () => {
    expect(
      alertIconFaults(
        `<Alert variant={TONE_VARIANT[tone]}>${icon("Icon")}${text}</Alert>`
      )
    ).toEqual([]);
  });
});
