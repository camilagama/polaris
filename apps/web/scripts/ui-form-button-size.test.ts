import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md manda o botão principal de formulário de página ou de diálogo de formulário em `Button size="xl"`, e o
 * "Cancelar" da mesma linha na mesma altura. A varredura lê todo `.tsx` de produção de `src/` e acha os que montam um
 * formulário com botão de envio (`<form`, `<DialogForm`, `type="submit"`, `type={"submit"}` ou `<SubmitButton`). Cada um cai numa de
 * três listas exatas e ordenadas: `FORM_BUTTONS` (quantos `<Button size="xl" type="submit">`, o principal, e quantos
 * `<Button size="xl">` de outro tipo, o Cancelar e a ação irmã da linha, o fonte tem: a conta é exata), `SUBMIT_BUTTON`
 * (só usa o `SubmitButton` de `sign-in/entry-ui.tsx`, que é xl e está em `FORM_BUTTONS`) e `NOT_PRIMARY` (o que não
 * usa xl de propósito, ou ainda não, com o motivo). Formulário novo fora das três reprova, e entrada que já não acha
 * formulário no arquivo também. Quando os botões do rodapé de um diálogo moram num arquivo compartilhado sem `<form`
 * (`OperationActions`), o diálogo leva `footer` e o arquivo compartilhado tem a conta exata em `FOOTERS`, com o total de `<Button` do arquivo
 * (não só os xl), para um `<Button` comum a mais não passar; `<button>` nu e outros componentes não entram na conta.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

const TAG_BOUNDARY = /[\s/>]/;
const SIZE_XL = /\bsize="xl"/;
const SUBMIT_TYPE = String.raw`\btype=(?:"submit"|\{\s*(?:"submit"|'submit')\s*\})`;
const TYPE_SUBMIT = new RegExp(SUBMIT_TYPE);

interface Expected {
  readonly file: string;
  /** The form's footer buttons live in this shared file, which `FOOTERS` counts; the form file itself has none. */
  readonly footer?: string;
  /** The component of the footer file that the form renders: an import nobody uses does not count. */
  readonly footerTag?: string;
  readonly other: number;
  readonly submit: number;
  /** Every `<Button` in the file, whatever its size: a shared footer fixes it so a plain button added there is seen. */
  readonly total?: number;
}

interface FooterExpected extends Expected {
  readonly total: number;
}

const FOOTER_OPERATION = "src/sales/sale-operation-actions.tsx";
const FOOTER_EXPENSE = "src/expenses/expense-form-parts.tsx";

const FORM_BUTTONS: readonly Expected[] = [
  { file: "src/catalog/category-form.tsx", other: 1, submit: 1 },
  { file: "src/catalog/product-dialog.tsx", other: 2, submit: 1 },
  { file: "src/catalog/product-media-panel.tsx", other: 0, submit: 1 },
  { file: "src/catalog/product-variants-form.tsx", other: 1, submit: 1 },
  { file: "src/catalog/public-catalog-panels.tsx", other: 0, submit: 1 },
  { file: "src/customers/customer-form.tsx", other: 1, submit: 1 },
  { file: "src/dashboard/goal-form.tsx", other: 2, submit: 2 },
  { file: "src/expenses/expense-category-form.tsx", other: 1, submit: 1 },
  {
    file: "src/expenses/expense-form.tsx",
    footer: FOOTER_EXPENSE,
    footerTag: "ExpenseFormFooter",
    other: 0,
    submit: 0,
  },
  {
    file: "src/expenses/expense-rule-form.tsx",
    footer: FOOTER_EXPENSE,
    footerTag: "ExpenseFormFooter",
    other: 0,
    submit: 0,
  },
  {
    file: "src/organization/close-store-section.tsx",
    other: 1,
    submit: 1,
  },
  {
    file: "src/payment-profiles/payment-profile-form.tsx",
    other: 3,
    submit: 1,
  },
  {
    file: "src/sales/sale-cancel-panel.tsx",
    footer: FOOTER_OPERATION,
    footerTag: "OperationActions",
    other: 0,
    submit: 0,
  },
  { file: "src/sales/sale-customer-panel.tsx", other: 1, submit: 1 },
  {
    file: "src/sales/sale-return-panel.tsx",
    footer: FOOTER_OPERATION,
    footerTag: "OperationActions",
    other: 0,
    submit: 0,
  },
  { file: "src/sales/sale-summary-panel.tsx", other: 0, submit: 2 },
  { file: "src/settings/stock-alert-tab.tsx", other: 0, submit: 1 },
  { file: "src/sign-in/entry-ui.tsx", other: 1, submit: 1 },
  { file: "src/subscription/subscription-offer.tsx", other: 0, submit: 1 },
  { file: "src/ui/filter-bar.tsx", other: 1, submit: 1 },
];

const FOOTERS: readonly FooterExpected[] = [
  { file: FOOTER_EXPENSE, other: 1, submit: 1, total: 2 },
  { file: FOOTER_OPERATION, other: 4, submit: 0, total: 4 },
];

const SUBMIT_BUTTON: readonly string[] = [
  "src/legal/acceptance/acceptance-page.tsx",
  "src/organization/organization-setup.tsx",
  "src/sign-in/change-password-page.tsx",
  "src/sign-in/confirm-email-page.tsx",
  "src/sign-in/email-sign-in-form.tsx",
  "src/sign-in/forgot-password-page.tsx",
  "src/sign-in/reset-password-page.tsx",
  "src/sign-in/sign-up-page.tsx",
];

interface NotPrimary {
  readonly file: string;
  readonly marks: number;
  readonly why: string;
}

const NOT_PRIMARY: readonly NotPrimary[] = [
  {
    file: "src/catalog/product-delete-dialog.tsx",
    marks: 2,
    why: "diálogo pequeno",
  },
  {
    file: "src/catalog/product-form.tsx",
    marks: 1,
    why: "só o <form id>: o botão de envio é o do rodapé de product-dialog.tsx (form=), que está em FORM_BUTTONS",
  },
  {
    file: "src/catalog/product-variant-parts.tsx",
    marks: 2,
    why: "formulário de uma seção de variantes (um campo por variante, de preço ou de código da combinação), com um botão de contorno só, no fim da lista",
  },
  {
    file: "src/inventory/stock-command-panel.tsx",
    marks: 1,
    why: "painel dentro da linha da lista",
  },
  {
    file: "src/offline-poc/offline-persistence-lab.tsx",
    marks: 2,
    why: "laboratório de prova do offline, com <button> nu fora do padrão de telas",
  },
  {
    file: "src/sales/sale-page.tsx",
    marks: 1,
    why: "só o <form> da Nova venda: o botão de envio é o da barra e do resumo, em sale-summary-panel.tsx, que está em FORM_BUTTONS",
  },
  {
    file: "src/ui-gallery/ui-gallery.tsx",
    marks: 2,
    why: "galeria dos componentes: mostra o botão no tamanho padrão e em xl lado a lado, de exemplo",
  },
  {
    file: "src/ui/dialog.tsx",
    marks: 1,
    why: "define o DialogForm; o botão de envio é de quem o usa",
  },
];

interface Counts {
  other: number;
  submit: number;
}

const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT_OR_STRING, (_match, quoted?: string) => quoted ?? "");

/** The opening tags of every `<Button`: the end comes from `jsxTagEnd`, so `=>` in a handler does not cut it. */
function buttonTags(rawSource: string): string[] {
  const source = withoutComments(rawSource);
  const tags: string[] = [];
  let from = source.indexOf("<Button");
  while (from !== -1) {
    const after = source[from + "<Button".length] ?? "";
    let end = from + "<Button".length;
    if (TAG_BOUNDARY.test(after)) {
      end = jsxTagEnd(source, end);
      tags.push(source.slice(from, end + 1));
    }
    from = source.indexOf("<Button", from + 1);
  }
  return tags;
}

function xlCounts(source: string): Counts {
  const counts: Counts = { other: 0, submit: 0 };
  for (const tag of buttonTags(source)) {
    if (!SIZE_XL.test(tag)) {
      continue;
    }
    if (TYPE_SUBMIT.test(tag)) {
      counts.submit += 1;
    } else {
      counts.other += 1;
    }
  }
  return counts;
}

function problems(expected: Expected, source: string): string[] {
  const found = xlCounts(source);
  const out: string[] = [];
  if (found.submit !== expected.submit) {
    out.push(
      `${expected.file}: ${found.submit} botão(ões) de envio em size="xl", esperado ${expected.submit}. O botão principal do formulário usa size="xl" (DESIGN.md).`
    );
  }
  if (found.other !== expected.other) {
    out.push(
      `${expected.file}: ${found.other} botão(ões) size="xl" que não é de envio (o Cancelar da linha), esperado ${expected.other}.`
    );
  }
  const total = expected.total === undefined ? null : buttonTags(source).length;
  if (total !== null && total !== expected.total) {
    out.push(
      `${expected.file}: ${total} <Button no arquivo, esperado ${expected.total}. Botão comum no rodapé compartilhado fica fora da conta dos xl: use size="xl" e atualize a entrada de FOOTERS.`
    );
  }
  return out;
}

const FORM_MARKER = new RegExp(
  `<form\\b|<DialogForm\\b|${SUBMIT_TYPE}|<SubmitButton\\b`,
  "g"
);
const OWN_SUBMIT = TYPE_SUBMIT;
const SUBMIT_BUTTON_TAG = /<SubmitButton\b/;
const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;

interface Lists {
  readonly buttons: readonly Expected[];
  readonly delegated: readonly string[];
  readonly footers?: readonly FooterExpected[];
  readonly notPrimary: readonly NotPrimary[];
}

const LISTS: Lists = {
  buttons: FORM_BUTTONS,
  delegated: SUBMIT_BUTTON,
  footers: FOOTERS,
  notPrimary: NOT_PRIMARY,
};

const FORM_OPENER = /<(?:form|DialogForm|SubmitButton)\b/;

const formMarks = (source: string) =>
  withoutComments(source).match(FORM_MARKER)?.length ?? 0;

const isProductionTsx = (name: string) =>
  TSX.test(name) && !TEST_TSX.test(name);

const sourcesUnder = (dir: string): string[] =>
  readdirSync(join(web, dir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        return sourcesUnder(path);
      }
      return isProductionTsx(entry.name) ? [path] : [];
    });

const isSorted = (names: readonly string[]) =>
  names.every(
    (name, index) =>
      index === 0 || (names[index - 1] ?? "").localeCompare(name, "en") < 0
  );

function listProblems(lists: Lists): string[] {
  const out: string[] = [];
  const groups: [string, string[]][] = [
    ["FORM_BUTTONS", lists.buttons.map((entry) => entry.file)],
    ["SUBMIT_BUTTON", [...lists.delegated]],
    ["NOT_PRIMARY", lists.notPrimary.map((entry) => entry.file)],
  ];
  const footers = (lists.footers ?? []).map((entry) => entry.file);
  for (const [name, files] of [...groups, ["FOOTERS", footers]] as const) {
    if (!isSorted(files)) {
      out.push(`${name} não está em ordem alfabética, sem repetir arquivo.`);
    }
  }
  const all = groups.flatMap(([, files]) => files);
  for (const file of new Set(all)) {
    if (all.indexOf(file) !== all.lastIndexOf(file)) {
      out.push(`${file}: está em mais de uma das três listas.`);
    }
  }
  for (const entry of lists.notPrimary) {
    if (entry.why.trim() === "") {
      out.push(`${entry.file}: a exceção precisa de um motivo (why).`);
    }
  }
  return out;
}

/** A form whose footer buttons live in a shared file has to import it, and the shared file has to be counted in `footers`. */
function footerProblems(
  expected: Expected,
  source: string,
  lists: Lists
): string[] {
  if (expected.footer === undefined) {
    return [];
  }
  const name = expected.footer.replace(/^.*\/|\.tsx$/g, "");
  const clean = withoutComments(source);
  const out: string[] = [];
  if (!clean.includes(`from "./${name}"`)) {
    out.push(
      `${expected.file}: declara os botões do rodapé em ${expected.footer} mas não o importa.`
    );
  }
  if (!new RegExp(`<${expected.footerTag ?? name}\\b`).test(clean)) {
    out.push(
      `${expected.file}: declara os botões do rodapé em ${expected.footer} mas não renderiza <${expected.footerTag ?? name}: botão escrito aqui não entra na conta dos xl.`
    );
  }
  if (!(lists.footers ?? []).some((entry) => entry.file === expected.footer)) {
    out.push(
      `${expected.file}: o rodapé ${expected.footer} não está em FOOTERS, e sem a conta dos botões xl a guarda não o vê.`
    );
  }
  return out;
}

/** Every production `.tsx` that builds a form is in exactly one list; an entry whose file has no form (or is gone) is stale. */
function sweepProblems(
  sources: ReadonlyMap<string, string>,
  lists: Lists
): string[] {
  const out = listProblems(lists);
  const exact = new Map(lists.buttons.map((entry) => [entry.file, entry]));
  const delegated = new Set(lists.delegated);
  const countedFooters = new Set(
    (lists.footers ?? []).map((entry) => entry.file)
  );
  const exempt = new Map(lists.notPrimary.map((entry) => [entry.file, entry]));
  for (const [file, source] of sources) {
    if (
      formMarks(source) === 0 ||
      (countedFooters.has(file) && !FORM_OPENER.test(withoutComments(source)))
    ) {
      continue;
    }
    const expected = exact.get(file);
    const exception = exempt.get(file);
    if (expected !== undefined) {
      out.push(...problems(expected, source));
      out.push(...footerProblems(expected, source, lists));
    } else if (delegated.has(file)) {
      const clean = withoutComments(source);
      if (OWN_SUBMIT.test(clean)) {
        out.push(
          `${file}: escreve o próprio type="submit"; passe a ele em FORM_BUTTONS com a conta dos botões xl.`
        );
      }
      if (!SUBMIT_BUTTON_TAG.test(clean)) {
        out.push(
          `${file}: está em SUBMIT_BUTTON mas já não usa <SubmitButton>; o botão de envio do formulário usa size="xl" (DESIGN.md).`
        );
      }
    } else if (exception === undefined) {
      out.push(
        `${file}: monta formulário com botão de envio e não está em nenhuma lista. O botão principal usa size="xl" (DESIGN.md): ponha o arquivo em FORM_BUTTONS, ou em NOT_PRIMARY com o motivo.`
      );
    } else {
      const found = formMarks(source);
      if (found !== exception.marks) {
        out.push(
          `${file}: ${found} marca(s) de formulário ou de envio (<form, <DialogForm, type="submit", <SubmitButton), esperado ${exception.marks}. Um formulário ou botão novo aqui pede a conta atualizada, e o botão principal usa size="xl" (DESIGN.md).`
        );
      }
    }
  }
  for (const footer of lists.footers ?? []) {
    if (!lists.buttons.some((entry) => entry.footer === footer.file)) {
      out.push(
        `${footer.file}: está em FOOTERS mas nenhum formulário de FORM_BUTTONS o declara em footer; tire a entrada.`
      );
    }
    const source = sources.get(footer.file);
    if (source === undefined) {
      out.push(`${footer.file}: está em FOOTERS mas o arquivo não existe.`);
    } else {
      out.push(...problems(footer, source));
    }
  }
  for (const file of [...exact.keys(), ...delegated, ...exempt.keys()]) {
    const source = sources.get(file);
    if (source === undefined || formMarks(source) === 0) {
      out.push(
        `${file}: está numa lista mas o arquivo não existe ou já não monta formulário; tire a entrada.`
      );
    }
  }
  return out;
}

describe("o botão principal dos formulários é size xl", () => {
  it("todo formulário de src/ está numa lista e leva o xl que ela diz", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(sweepProblems(sources, LISTS)).toEqual([]);
  });

  it("o Cancelar de Trocar senha é um LinkButton xl, na altura do botão de envio da mesma linha", () => {
    const source = withoutComments(
      readFileSync(join(web, "src/sign-in/change-password-page.tsx"), "utf8")
    );
    const tags: string[] = [];
    for (let from = source.indexOf("<LinkButton"); from !== -1; ) {
      const end = jsxTagEnd(source, from + "<LinkButton".length);
      tags.push(source.slice(from, end + 1));
      from = source.indexOf("<LinkButton", end);
    }
    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatch(SIZE_XL);
  });

  it("lê o fim do botão fora de chaves e de textos: => e > dentro de um valor não o cortam", () => {
    const source = `<Button onClick={() => go(a > b)} title="a > b" size="xl" type="submit">Salvar</Button>
      <Button size="xl" type="button" variant="outline" render={<a href="/x" />}>Cancelar</Button>`;
    expect(xlCounts(source)).toEqual({ other: 1, submit: 1 });
  });

  it("controle plantado: o <Button escrito dentro dos atributos de outro também é lido", () => {
    expect(
      xlCounts(
        `<Button size="xl" type="button" render={<Button size="xl" />}>Cancelar</Button>`
      )
    ).toEqual({ other: 2, submit: 0 });
    expect(
      buttonTags(`<Button render={<Button size="xl" />}>x</Button>`)
    ).toHaveLength(2);
  });

  it("controle plantado: o botão de envio que volta ao padrão reprova", () => {
    const expected: Expected = { file: "planted.tsx", other: 1, submit: 1 };
    const kept = `<Button onClick={onCancel} size="xl" type="button" variant="outline">Cancelar</Button>
      <Button size="xl" type="submit">Salvar</Button>`;
    const reverted = kept.replace(
      '<Button size="xl" type="submit">',
      '<Button type="submit">'
    );
    expect(problems(expected, kept)).toEqual([]);
    expect(problems(expected, reverted)).toEqual([
      'planted.tsx: 0 botão(ões) de envio em size="xl", esperado 1. O botão principal do formulário usa size="xl" (DESIGN.md).',
    ]);
  });

  it("controle plantado: o Cancelar que troca de tamanho e o tamanho que vira variável reprovam", () => {
    const expected: Expected = { file: "planted.tsx", other: 1, submit: 1 };
    const submit = '<Button size="xl" type="submit">Salvar</Button>';
    const cancel =
      '<Button onClick={onCancel} size="xl" type="button">Cancelar</Button>';
    expect(
      problems(
        expected,
        `<Button onClick={onCancel} size="md" type="button">Cancelar</Button>${submit}`
      )
    ).toEqual([
      'planted.tsx: 0 botão(ões) size="xl" que não é de envio (o Cancelar da linha), esperado 1.',
    ]);
    expect(
      problems(
        expected,
        `${cancel}<Button size={size} type="submit">Salvar</Button>`
      )
    ).toEqual([
      'planted.tsx: 0 botão(ões) de envio em size="xl", esperado 1. O botão principal do formulário usa size="xl" (DESIGN.md).',
    ]);
  });

  it("controle plantado: um botão xl a mais no arquivo pede a lista atualizada", () => {
    const expected: Expected = { file: "planted.tsx", other: 0, submit: 1 };
    expect(
      problems(
        expected,
        '<Button size="xl" type="submit">A</Button><Button size="xl" type="button">B</Button>'
      )
    ).toEqual([
      'planted.tsx: 1 botão(ões) size="xl" que não é de envio (o Cancelar da linha), esperado 0.',
    ]);
  });

  it("controle plantado: um botão escrito dentro de comentário não conta", () => {
    expect(
      xlCounts(`// <Button size="xl" type="submit">
        /* <Button size="xl" type="button"> */
        <Button type="submit">Salvar</Button>`)
    ).toEqual({ other: 0, submit: 0 });
  });

  it("controle plantado: formulário de diálogo sem xl fora das listas reprova", () => {
    const form = `<DialogForm onSubmit={save}><DialogFooter><Button type="submit">Salvar</Button></DialogFooter></DialogForm>`;
    const sources = new Map([["src/novo/novo-form.tsx", form]]);
    const expected =
      'src/novo/novo-form.tsx: monta formulário com botão de envio e não está em nenhuma lista. O botão principal usa size="xl" (DESIGN.md): ponha o arquivo em FORM_BUTTONS, ou em NOT_PRIMARY com o motivo.';
    expect(
      sweepProblems(sources, {
        ...LISTS,
        buttons: [],
        delegated: [],
        footers: [],
        notPrimary: [],
      })
    ).toEqual([expected]);
    expect(
      sweepProblems(sources, {
        buttons: [],
        delegated: [],
        notPrimary: [
          { file: "src/novo/novo-form.tsx", marks: 2, why: "de teste" },
        ],
      })
    ).toEqual([]);
    expect(
      sweepProblems(sources, {
        buttons: [{ file: "src/novo/novo-form.tsx", other: 0, submit: 1 }],
        delegated: [],
        notPrimary: [],
      })
    ).toEqual([
      'src/novo/novo-form.tsx: 0 botão(ões) de envio em size="xl", esperado 1. O botão principal do formulário usa size="xl" (DESIGN.md).',
    ]);
  });

  it("controle plantado: formulário que passa a usar xl e <SubmitButton> sem type próprio passam", () => {
    const withXl =
      '<form><Button size="xl" type="submit">Salvar</Button></form>';
    const delegated = "<form><SubmitButton>Entrar</SubmitButton></form>";
    const sources = new Map([
      ["src/a/a.tsx", withXl],
      ["src/b/b.tsx", delegated],
    ]);
    expect(
      sweepProblems(sources, {
        buttons: [{ file: "src/a/a.tsx", other: 0, submit: 1 }],
        delegated: ["src/b/b.tsx"],
        notPrimary: [],
      })
    ).toEqual([]);
  });

  it("controle plantado: entrada que já não acha formulário, repetida ou sem motivo reprova", () => {
    const sources = new Map([
      ["src/a/a.tsx", "<div>sem formulário</div>"],
      [
        "src/b/b.tsx",
        '<form><Button size="xl" type="submit">Ok</Button></form>',
      ],
    ]);
    const stale =
      "src/a/a.tsx: está numa lista mas o arquivo não existe ou já não monta formulário; tire a entrada.";
    expect(
      sweepProblems(sources, {
        buttons: [{ file: "src/b/b.tsx", other: 0, submit: 1 }],
        delegated: [],
        notPrimary: [{ file: "src/a/a.tsx", marks: 1, why: "x" }],
      })
    ).toEqual([stale]);
    expect(
      sweepProblems(sources, {
        buttons: [{ file: "src/b/b.tsx", other: 0, submit: 1 }],
        delegated: ["src/b/b.tsx"],
        notPrimary: [{ file: "src/z/gone.tsx", marks: 1, why: " " }],
      })
    ).toEqual([
      "src/b/b.tsx: está em mais de uma das três listas.",
      "src/z/gone.tsx: a exceção precisa de um motivo (why).",
      "src/z/gone.tsx: está numa lista mas o arquivo não existe ou já não monta formulário; tire a entrada.",
    ]);
  });

  it("controle plantado: arquivo delegado que escreve o próprio type=submit reprova, e a lista fora de ordem também", () => {
    const sources = new Map([
      ["src/b/b.tsx", '<form><Button type="submit">Ok</Button></form>'],
    ]);
    expect(
      sweepProblems(sources, {
        buttons: [],
        delegated: ["src/b/b.tsx"],
        notPrimary: [],
      })
    ).toEqual([
      'src/b/b.tsx: escreve o próprio type="submit"; passe a ele em FORM_BUTTONS com a conta dos botões xl.',
      'src/b/b.tsx: está em SUBMIT_BUTTON mas já não usa <SubmitButton>; o botão de envio do formulário usa size="xl" (DESIGN.md).',
    ]);
    expect(
      listProblems({
        buttons: [],
        delegated: ["src/b.tsx", "src/a.tsx"],
        notPrimary: [],
      })
    ).toEqual([
      "SUBMIT_BUTTON não está em ordem alfabética, sem repetir arquivo.",
    ]);
  });

  it("controle plantado: formulário ou botão a mais num arquivo de exceção reprova", () => {
    const lists: Lists = {
      buttons: [],
      delegated: [],
      notPrimary: [{ file: "src/c/c.tsx", marks: 2, why: "de teste" }],
    };
    const one = '<form><Button type="submit">Ok</Button></form>';
    expect(sweepProblems(new Map([["src/c/c.tsx", one]]), lists)).toEqual([]);
    expect(
      sweepProblems(
        new Map([["src/c/c.tsx", `${one}<form><Button>Outro</Button></form>`]]),
        lists
      )
    ).toEqual([
      'src/c/c.tsx: 3 marca(s) de formulário ou de envio (<form, <DialogForm, type="submit", <SubmitButton), esperado 2. Um formulário ou botão novo aqui pede a conta atualizada, e o botão principal usa size="xl" (DESIGN.md).',
    ]);
  });

  it("controle plantado: o botão que sai do <SubmitButton> reprova, e type=submit sozinho ou só em comentário", () => {
    const delegated: Lists = {
      buttons: [],
      delegated: ["src/d/d.tsx"],
      notPrimary: [],
    };
    expect(
      sweepProblems(
        new Map([
          ["src/d/d.tsx", '<form><Button size="sm">Ok</Button></form>'],
        ]),
        delegated
      )
    ).toEqual([
      'src/d/d.tsx: está em SUBMIT_BUTTON mas já não usa <SubmitButton>; o botão de envio do formulário usa size="xl" (DESIGN.md).',
    ]);
    const none: Lists = { buttons: [], delegated: [], notPrimary: [] };
    expect(
      sweepProblems(
        new Map([["src/e/e.tsx", '<Button type="submit">Salvar</Button>']]),
        none
      )
    ).toHaveLength(1);
    expect(
      sweepProblems(
        new Map([["src/e/e.tsx", '// <form>\n/* <Button type="submit"> */']]),
        none
      )
    ).toEqual([]);
  });

  it('controle plantado: type={"submit"} e type={\'submit\'} contam como envio, type="button" e type={"button"} não', () => {
    const submits = [
      '<Button type="submit">',
      '<Button type={"submit"}>',
      "<Button type={'submit'}>",
      '<Button type={ "submit" }>',
      "<Button type={\n'submit'\n}>",
    ];
    for (const tag of submits) {
      expect(formMarks(tag), tag).toBe(1);
      expect(OWN_SUBMIT.test(tag), tag).toBe(true);
    }
    const others = [
      '<Button type="button">',
      '<Button type={"button"}>',
      "<Button type={'button'}>",
      "<Button type={submitType}>",
    ];
    for (const tag of others) {
      expect(formMarks(tag), tag).toBe(0);
      expect(OWN_SUBMIT.test(tag), tag).toBe(false);
    }
  });

  it("controle plantado: o envio escrito entre chaves tem de estar numa lista e conta como xl de envio", () => {
    const source = `<Button size="xl" type={"submit"}>Salvar</Button>
      <Button size="xl" type={'button'}>Cancelar</Button>`;
    expect(xlCounts(source)).toEqual({ other: 1, submit: 1 });
    const none: Lists = { buttons: [], delegated: [], notPrimary: [] };
    expect(
      sweepProblems(new Map([["src/f/f.tsx", source]]), none)
    ).toHaveLength(1);
    expect(
      sweepProblems(
        new Map([["src/g/g.tsx", "<Button type={'button'} />"]]),
        none
      )
    ).toEqual([]);
    expect(
      sweepProblems(
        new Map([
          [
            "src/h/h.tsx",
            "<form><SubmitButton>Ok</SubmitButton><Button type={'submit'}>X</Button></form>",
          ],
        ]),
        { buttons: [], delegated: ["src/h/h.tsx"], notPrimary: [] }
      )
    ).toEqual([
      'src/h/h.tsx: escreve o próprio type="submit"; passe a ele em FORM_BUTTONS com a conta dos botões xl.',
    ]);
  });

  it("controle plantado: o botão comum no rodapé compartilhado, ou o rodapé não importado, reprova", () => {
    const footer = (confirm: string) =>
      `<Button onClick={a} size="xl" type="button">Voltar</Button><Button onClick={b} ${confirm} type="button">Ok</Button>`;
    const panel = "<DialogForm onSubmit={s}><Actions /></DialogForm>";
    const lists = (importsFooter: boolean): [Map<string, string>, Lists] => [
      new Map([
        [
          "src/p/panel.tsx",
          importsFooter ? `import { A } from "./actions";${panel}` : panel,
        ],
        ["src/p/actions.tsx", footer('size="xl"')],
      ]),
      {
        buttons: [
          {
            file: "src/p/panel.tsx",
            footer: "src/p/actions.tsx",
            footerTag: "Actions",
            other: 0,
            submit: 0,
          },
        ],
        delegated: [],
        footers: [{ file: "src/p/actions.tsx", other: 2, submit: 0, total: 2 }],
        notPrimary: [],
      },
    ];
    expect(sweepProblems(...lists(true))).toEqual([]);
    expect(sweepProblems(...lists(false))).toEqual([
      "src/p/panel.tsx: declara os botões do rodapé em src/p/actions.tsx mas não o importa.",
    ]);
    const [sources, withFooters] = lists(true);
    expect(
      sweepProblems(
        new Map([...sources, ["src/p/actions.tsx", footer("")]]),
        withFooters
      )
    ).toEqual([
      'src/p/actions.tsx: 1 botão(ões) size="xl" que não é de envio (o Cancelar da linha), esperado 2.',
    ]);
    expect(sweepProblems(sources, { ...withFooters, footers: [] })).toEqual([
      "src/p/panel.tsx: o rodapé src/p/actions.tsx não está em FOOTERS, e sem a conta dos botões xl a guarda não o vê.",
    ]);
  });

  it("controle plantado: o rodapé compartilhado com envio é contado por FOOTERS, sem entrar sozinho nas listas de formulário", () => {
    const footer =
      '<Button size="xl" type="button">Voltar</Button><Button size="xl" type="submit">Ok</Button>';
    const sources = new Map([
      [
        "src/p/panel.tsx",
        'import { A } from "./actions";<DialogForm onSubmit={s}><Actions /></DialogForm>',
      ],
      ["src/p/actions.tsx", footer],
    ]);
    const lists: Lists = {
      buttons: [
        {
          file: "src/p/panel.tsx",
          footer: "src/p/actions.tsx",
          footerTag: "Actions",
          other: 0,
          submit: 0,
        },
      ],
      delegated: [],
      footers: [{ file: "src/p/actions.tsx", other: 1, submit: 1, total: 2 }],
      notPrimary: [],
    };
    expect(sweepProblems(sources, lists)).toEqual([]);
    expect(
      sweepProblems(
        new Map([
          ...sources,
          [
            "src/p/actions.tsx",
            `<DialogForm onSubmit={s}>${footer}</DialogForm>`,
          ],
        ]),
        lists
      )
    ).toEqual([
      'src/p/actions.tsx: monta formulário com botão de envio e não está em nenhuma lista. O botão principal usa size="xl" (DESIGN.md): ponha o arquivo em FORM_BUTTONS, ou em NOT_PRIMARY com o motivo.',
    ]);
    expect(
      sweepProblems(
        new Map([
          ...sources,
          [
            "src/p/actions.tsx",
            footer.replace('size="xl" type="submit"', 'type="submit"'),
          ],
        ]),
        lists
      )
    ).toEqual([
      'src/p/actions.tsx: 0 botão(ões) de envio em size="xl", esperado 1. O botão principal do formulário usa size="xl" (DESIGN.md).',
    ]);
  });

  it("controle plantado: um botão comum a mais no rodapé compartilhado reprova, e o xl a mais também", () => {
    const panel =
      'import { A } from "./actions";<DialogForm onSubmit={s}><Actions /></DialogForm>';
    const plain = '<Button size="xl" type="button">Ok</Button>';
    const lists: Lists = {
      buttons: [
        {
          file: "src/p/panel.tsx",
          footer: "src/p/actions.tsx",
          footerTag: "Actions",
          other: 0,
          submit: 0,
        },
      ],
      delegated: [],
      footers: [{ file: "src/p/actions.tsx", other: 1, submit: 0, total: 1 }],
      notPrimary: [],
    };
    const run = (actions: string) =>
      sweepProblems(
        new Map([
          ["src/p/panel.tsx", panel],
          ["src/p/actions.tsx", actions],
        ]),
        lists
      );
    expect(run(plain)).toEqual([]);
    expect(
      run(`${plain}<Button onClick={x} type="button">Mais</Button>`)
    ).toEqual([
      'src/p/actions.tsx: 2 <Button no arquivo, esperado 1. Botão comum no rodapé compartilhado fica fora da conta dos xl: use size="xl" e atualize a entrada de FOOTERS.',
    ]);
    expect(run(`${plain}${plain}`)).toEqual([
      'src/p/actions.tsx: 2 botão(ões) size="xl" que não é de envio (o Cancelar da linha), esperado 1.',
      'src/p/actions.tsx: 2 <Button no arquivo, esperado 1. Botão comum no rodapé compartilhado fica fora da conta dos xl: use size="xl" e atualize a entrada de FOOTERS.',
    ]);
    expect(run(`${plain}<ButtonGroup />`)).toEqual([]);
  });

  it("controle plantado: o mesmo arquivo duas vezes em FOOTERS, ou FOOTERS fora de ordem, reprova", () => {
    const entry = { file: "src/p/actions.tsx", other: 1, submit: 0, total: 1 };
    const base: Lists = {
      buttons: [],
      delegated: [],
      footers: [entry],
      notPrimary: [],
    };
    expect(listProblems(base)).toEqual([]);
    expect(listProblems({ ...base, footers: [entry, entry] })).toEqual([
      "FOOTERS não está em ordem alfabética, sem repetir arquivo.",
    ]);
    expect(
      listProblems({
        ...base,
        footers: [entry, { ...entry, file: "src/a/actions.tsx" }],
      })
    ).toEqual(["FOOTERS não está em ordem alfabética, sem repetir arquivo."]);
  });

  it("controle plantado: o painel que importa o rodapé mas escreve o próprio botão, e a entrada de FOOTERS sem dono, reprovam", () => {
    const own =
      'import { A } from "./actions";<DialogForm onSubmit={s}><Button type="button">Ok</Button></DialogForm>';
    const lists: Lists = {
      buttons: [
        {
          file: "src/p/panel.tsx",
          footer: "src/p/actions.tsx",
          footerTag: "Actions",
          other: 0,
          submit: 0,
        },
      ],
      delegated: [],
      footers: [{ file: "src/p/actions.tsx", other: 1, submit: 0, total: 1 }],
      notPrimary: [],
    };
    const actions = '<Button size="xl" type="button">Ok</Button>';
    const sources = new Map([
      ["src/p/panel.tsx", own],
      ["src/p/actions.tsx", actions],
    ]);
    expect(sweepProblems(sources, lists)).toEqual([
      "src/p/panel.tsx: declara os botões do rodapé em src/p/actions.tsx mas não renderiza <Actions: botão escrito aqui não entra na conta dos xl.",
    ]);
    expect(
      sweepProblems(sources, {
        ...lists,
        buttons: [],
        notPrimary: [{ file: "src/p/panel.tsx", marks: 1, why: "de teste" }],
      })
    ).toEqual([
      "src/p/actions.tsx: está em FOOTERS mas nenhum formulário de FORM_BUTTONS o declara em footer; tire a entrada.",
    ]);
  });

  it("só os .tsx de produção entram na varredura", () => {
    expect(isProductionTsx("a.tsx")).toBe(true);
    expect(isProductionTsx("a.test.tsx")).toBe(false);
    expect(isProductionTsx("a.ts")).toBe(false);
  });
});
