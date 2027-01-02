import { describe, expect, it } from "vitest";
import { extraCellsMessage } from "../../catalog/product-import-rows";
import {
  CONTACT_REQUIRED_TEXT,
  CUSTOMER_EMAIL_INVALID_TEXT,
  NAME_REQUIRED_TEXT,
} from "../customers-model";
import {
  type CustomerFileRead,
  type CustomerImportPlan,
  customerDurationText,
  customerFailedCsv,
  customerFailedRows,
  customerPreviewCounts,
  customerPreviewRows,
  customerResultTexts,
  customerRowErrors,
  customerTemplateCsv,
  EMAIL_TOO_LONG,
  EXISTS_ARCHIVED_IN_PREVIEW,
  NAME_TOO_LONG,
  PHONE_TOO_LONG,
  planCustomerImport,
  readCustomerFile,
  readCustomerFileBytes,
  summarizeCustomerImport,
} from "./customer-import-model";

const FORMULA_CELL = /(^|;)[=+\-@]/;
const encode = (text: string) => new TextEncoder().encode(text);
const HEADER = "Nome;Telefone;E-mail;Observações";

function readOk(bytes: Uint8Array) {
  const read = readCustomerFile(bytes);
  if (read.kind !== "ok") {
    throw new Error(`problem: ${read.problem}`);
  }
  return read;
}

function planOf(
  text: string,
  existing: Parameters<typeof planCustomerImport>[1] = []
): CustomerImportPlan {
  return planCustomerImport(readOk(encode(text)), existing);
}

const email = (local: string, size: number) =>
  `${local}${"a".repeat(size - local.length - "@x.com".length)}@x.com`;

describe("AC-CD1-1: each row passes through the rules of the form", () => {
  const cases: ReadonlyArray<{
    errors: ReadonlyArray<{ column: string; message: string }>;
    label: string;
    source: { email: string; name: string; notes: string; phone: string };
  }> = [
    {
      errors: [],
      label: "valid: name and phone",
      source: { email: "", name: "Ana", notes: "", phone: "11988887777" },
    },
    {
      errors: [],
      label: "valid: name and e-mail only",
      source: { email: "ana@x.com", name: "Ana", notes: "", phone: "" },
    },
    {
      errors: [{ column: "contact", message: CONTACT_REQUIRED_TEXT }],
      label: "no contact",
      source: { email: "", name: "Ana", notes: "x", phone: "   " },
    },
    {
      errors: [{ column: "name", message: NAME_REQUIRED_TEXT }],
      label: "empty name",
      source: { email: "", name: "  ", notes: "", phone: "1" },
    },
    {
      errors: [],
      label: "name of 200",
      source: { email: "", name: "n".repeat(200), notes: "", phone: "1" },
    },
    {
      errors: [{ column: "name", message: NAME_TOO_LONG }],
      label: "name of 201",
      source: { email: "", name: "n".repeat(201), notes: "", phone: "1" },
    },
    {
      errors: [],
      label: "e-mail of 254",
      source: { email: email("a", 254), name: "Ana", notes: "", phone: "" },
    },
    {
      errors: [{ column: "email", message: EMAIL_TOO_LONG }],
      label: "e-mail of 255",
      source: { email: email("a", 255), name: "Ana", notes: "", phone: "" },
    },
    {
      errors: [{ column: "phone", message: PHONE_TOO_LONG }],
      label: "phone of 41",
      source: { email: "", name: "Ana", notes: "", phone: "1".repeat(41) },
    },
    {
      errors: [{ column: "email", message: CUSTOMER_EMAIL_INVALID_TEXT }],
      label: "e-mail the server refuses",
      source: { email: "ana@", name: "Ana", notes: "", phone: "1" },
    },
  ];

  it.each(cases)("$label", ({ errors, source }) => {
    expect(customerRowErrors(source)).toEqual(errors);
  });

  it("says the row number, the column and the reason of a row with an error", () => {
    const plan = planOf(`${HEADER}\nAna;;;\n;11988887777;;\n`);
    expect(plan.toSend).toEqual([]);
    expect(
      plan.refused.map((row) => [row.rowNumber, row.errors[0]?.column])
    ).toEqual([
      [2, "contact"],
      [3, "name"],
    ]);
    expect(customerPreviewRows(plan)).toEqual([
      expect.objectContaining({
        name: "Ana",
        reason: CONTACT_REQUIRED_TEXT,
        rowNumber: 2,
        situation: "error",
      }),
      expect.objectContaining({
        name: "",
        reason: NAME_REQUIRED_TEXT,
        rowNumber: 3,
        situation: "error",
      }),
    ]);
  });

  it("lets a row with only a phone, or only an e-mail, enter", () => {
    const plan = planOf(`${HEADER}\nAna;11988887777;;\nBia;;bia@x.com;\n`);
    expect(plan.toSend.map((row) => row.profile)).toEqual([
      { email: null, name: "Ana", notes: null, phone: "11988887777" },
      { email: "bia@x.com", name: "Bia", notes: null, phone: null },
    ]);
  });

  it("refuses a row with more cells than the header, and keeps the rows around it", () => {
    const plan = planOf(`${HEADER}\nAna;1;;;sobrou\nBia;2;;\n`);
    expect(plan.refused.map((row) => [row.rowNumber, row.errors])).toEqual([
      [2, [{ column: null, message: extraCellsMessage(";") }]],
    ]);
    expect(plan.toSend.map((row) => row.rowNumber)).toEqual([3]);
  });

  it("does not refuse a cell of only spaces past the header, and ignores a decorated header", () => {
    const blank = planOf(`${HEADER}\nAna;1;;;   \n`);
    expect(blank.refused).toEqual([]);
    expect(blank.toSend.map((row) => row.rowNumber)).toEqual([2]);
    const decorated = planOf("Nome*: ;Telefone\nAna;1\n");
    expect(decorated.toSend.map((row) => row.profile.name)).toEqual(["Ana"]);
  });
});

describe("what the file must have", () => {
  it.each([
    [
      "a header with 'Nome completo' and no 'Nome'",
      "Nome completo;Telefone\nAna;1\n",
      { problem: "missing_name_column" },
    ],
    [
      "no Telefone and no E-mail",
      "Nome;Observações\nAna;x\n",
      { problem: "missing_contact_column" },
    ],
    [
      "a column twice",
      "Nome;Telefone;Telefone\nAna;1;2\n",
      {
        problem: "repeated_column",
        repeatedHeaders: ["Telefone", "Telefone"],
      },
    ],
    ["nothing", "", { problem: "empty" }],
    [
      "a quote that never closes",
      `${HEADER}\n"Ana;1\n`,
      { problem: "unclosed_quote", rowNumber: 2 },
    ],
  ])("refuses %s", (_label, text, refusal) => {
    expect(readCustomerFile(encode(text))).toEqual({
      kind: "problem",
      ...refusal,
    });
  });

  it("refuses a file of 501 rows and takes one of 500", () => {
    const rows = (count: number) =>
      `${HEADER}\n${Array.from({ length: count }, (_, index) => `C${index};${index + 1};;`).join("\n")}\n`;
    expect(readCustomerFile(encode(rows(501)))).toEqual({
      kind: "problem",
      problem: "too_many_rows",
    });
    expect(readOk(encode(rows(500))).rows).toHaveLength(500);
  });

  it("does not read a file past 1 MB", async () => {
    expect(
      await readCustomerFileBytes({
        arrayBuffer: () => Promise.reject(new Error("never read")),
        size: 1024 * 1024 + 1,
      })
    ).toBeNull();
  });

  it("keeps the number of the row of the spreadsheet across a blank line", () => {
    const plan = planOf(`${HEADER}\nAna;1;;\n\n;;;\nBia;2;;\n`);
    expect(plan.toSend.map((row) => row.rowNumber)).toEqual([2, 5]);
    expect(plan.total).toBe(2);
  });

  it("matches the headers without accents, case or the aliases of a spreadsheet", () => {
    const plan = planOf("NOME;CELULAR;email;observacao\nAna;11;a@x.com;oi\n");
    expect(plan.toSend[0]?.profile).toEqual({
      email: "a@x.com",
      name: "Ana",
      notes: "oi",
      phone: "11",
    });
  });
});

describe("AC-CD1-7: formats of Brazil", () => {
  const body = [
    "Ana Lima;(11) 98888-7777;ana@x.com;Cliente de São Paulo",
    "José;;jose@x.com;",
  ];
  const expected = [
    {
      email: "ana@x.com",
      name: "Ana Lima",
      notes: "Cliente de São Paulo",
      phone: "(11) 98888-7777",
    },
    { email: "jose@x.com", name: "José", notes: null, phone: null },
  ];
  const semicolons = `${HEADER}\n${body.join("\n")}\n`;
  const commas = `Nome,Telefone,E-mail,Observações\n${body
    .map((line) => line.split(";").join(","))
    .join("\n")}\n`;

  function windows1252(text: string): Uint8Array {
    const codes: Record<string, number> = {
      ã: 0xe3,
      ç: 0xe7,
      é: 0xe9,
      õ: 0xf5,
    };
    return Uint8Array.from(
      Array.from(text, (char) => codes[char] ?? char.charCodeAt(0))
    );
  }

  it.each([
    ["UTF-8 without a mark, with ';'", encode(semicolons)],
    [
      "UTF-8 with the byte-order mark, with ';'",
      Uint8Array.from([0xef, 0xbb, 0xbf, ...encode(semicolons)]),
    ],
    ["UTF-8 with ','", encode(commas)],
    ["Windows-1252 with ';'", windows1252(semicolons)],
  ])(
    "reads %s with the accents and the mask of the phone as they are",
    (_label, bytes) => {
      const plan = planCustomerImport(readOk(bytes), []);
      expect(plan.toSend.map((row) => row.profile)).toEqual(expected);
      expect(plan.refused).toEqual([]);
    }
  );

  it("keeps a comma inside quotes as text", () => {
    const plan = planOf(`${HEADER}\n"Lima, Ana";1;;"a; b"\n`);
    expect(plan.toSend[0]?.profile).toMatchObject({
      name: "Lima, Ana",
      notes: "a; b",
    });
  });
});

describe("a customer that already exists, or repeats in the file", () => {
  const store = [
    { archived: false, email: "ativa@x.com", phone: "11911111111" },
    { archived: true, email: "velha@x.com", phone: "11922222222" },
  ];

  it("skips a row with the same phone or the same e-mail (any case) as a customer of the store, and says it", () => {
    const plan = planOf(
      `${HEADER}\nA;11911111111;;\nB;;ATIVA@X.COM;\nC;11933333333;novo@x.com;\n`,
      store
    );
    expect(plan.toSend.map((row) => row.profile.name)).toEqual(["C"]);
    expect(plan.existing.map((row) => [row.rowNumber, row.archived])).toEqual([
      [2, false],
      [3, false],
    ]);
    expect(customerPreviewCounts(plan)).toEqual([
      "3 linhas no arquivo",
      "1 vai ser criado",
      "2 já existem (ficam como estão)",
    ]);
  });

  it("an e-mail equal to one of an archived customer counts as existing and says archived", () => {
    const plan = planOf(`${HEADER}\nA;;velha@x.com;\n`, store);
    expect(plan.toSend).toEqual([]);
    expect(customerPreviewRows(plan)).toEqual([
      expect.objectContaining({
        reason: EXISTS_ARCHIVED_IN_PREVIEW,
        situation: "exists",
      }),
    ]);
  });

  it("says active, not archived, when the phone is an archived one's and the e-mail an active one's", () => {
    const plan = planOf(`${HEADER}\nA;11922222222;ativa@x.com;\n`, store);
    expect(plan.existing[0]?.archived).toBe(false);
  });

  it("an anonymized customer (no phone, no e-mail) matches nothing", () => {
    const plan = planOf(`${HEADER}\nA;1;;\n`, [
      { archived: false, email: null, phone: null },
    ]);
    expect(plan.toSend).toHaveLength(1);
  });

  it("makes 'Linha repetida' an error when two rows of the file share a phone or an e-mail; the first one is the one that enters", () => {
    const plan = planOf(
      `${HEADER}\nAna;11988887777;;\nOutra Ana;11988887777;;\nBia;;b@x.com;\nBia 2;1;B@X.COM;\n`
    );
    expect(plan.toSend.map((row) => row.profile.name)).toEqual(["Ana", "Bia"]);
    expect(
      plan.refused.map((row) => [row.rowNumber, row.errors[0]?.message])
    ).toEqual([
      [3, "Linha repetida: o telefone ou o e-mail é o mesmo da linha 2."],
      [5, "Linha repetida: o telefone ou o e-mail é o mesmo da linha 4."],
    ]);
  });

  it("a row repeated after one that already exists is a repeat, not a second 'já existe'", () => {
    const plan = planOf(`${HEADER}\nA;11911111111;;\nB;11911111111;;\n`, store);
    expect(plan.existing).toHaveLength(1);
    expect(plan.refused.map((row) => row.rowNumber)).toEqual([3]);
  });

  it("does not compare a phone typed with another mask: the rule is the form's (as typed)", () => {
    const plan = planOf(`${HEADER}\nA;(11) 91111-1111;;\n`, store);
    expect(plan.toSend).toHaveLength(1);
  });
});

describe("AC-CD1-6: hostile content is only text", () => {
  const hostile = [
    '=HYPERLINK("http://evil.example","clique")',
    "+cmd|' /C calc'!A0",
    "-2+3",
    "@SUM(1+1)",
    "<img src=x onerror=alert(1)>",
  ];

  it("keeps the name, the e-mail and the notes exactly as they came: nothing is cleaned, nothing is run", () => {
    const lines = hostile.map(
      (value, index) =>
        `"${value.replaceAll('"', '""')}";${index + 1};;"${value.replaceAll('"', '""')}"`
    );
    const plan = planOf(`${HEADER}\n${lines.join("\n")}\n`);
    expect(plan.refused).toEqual([]);
    expect(plan.toSend.map((row) => row.profile.name)).toEqual(hostile);
    expect(plan.toSend.map((row) => row.profile.notes)).toEqual(hostile);
  });

  it("writes the CSV of the rows that failed with an apostrophe before every cell a spreadsheet would run", () => {
    const plan = planOf(`${HEADER}\n"=HYPERLINK(""x"")";;;"@x"\n"+a";;;\n`);
    const csv = customerFailedCsv(customerFailedRows(plan, null));
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@x");
    expect(csv).toContain("'+a");
    const dataLines = csv.split("\r\n").slice(1).filter(Boolean);
    for (const line of dataLines) {
      expect(line).not.toMatch(FORMULA_CELL);
    }
  });

  it("shows the name of a row as plain text in the preview", () => {
    const plan = planOf(`${HEADER}\n"<img src=x onerror=alert(1)>";1;;\n`);
    expect(customerPreviewRows(plan)[0]?.name).toBe(
      "<img src=x onerror=alert(1)>"
    );
  });
});

describe("the result", () => {
  const plan = planOf(`${HEADER}\nA;1;;\nB;2;;\nC;3;;\nD;;;\nE;5;;\n`, [
    { archived: false, email: null, phone: "5" },
  ]);
  const rows = plan.toSend.map((row, index) => ({
    ...row,
    commandId: `c${index}`,
    customerId: `u${index}`,
  }));

  it("counts what entered, what the server refused and what has no answer, and does not count a left out row as entered", () => {
    const run = {
      results: new Map<
        number,
        { kind: "created" } | { code: string | null; kind: "refused" }
      >([
        [2, { kind: "created" }],
        [3, { code: "BAD_REQUEST", kind: "refused" }],
      ]),
      rows,
      skipped: new Set<number>(),
    };
    expect(summarizeCustomerImport(run)).toEqual({
      entered: 1,
      failed: 1,
      pending: 1,
      skipped: 0,
    });
    expect(customerResultTexts(plan, run)).toEqual({
      existing: "1 já estava na loja e ficou como estava.",
      notEntered: "2 linhas não entraram.",
      title: "1 cliente criado.",
      unconfirmed:
        "1 linha não foi confirmada: confira na lista de clientes antes de enviar de novo.",
    });
    expect(
      customerFailedRows(plan, run).map((row) => [row.rowNumber, row.kind])
    ).toEqual([
      [3, "not_entered"],
      [4, "unconfirmed"],
      [5, "error"],
    ]);
  });

  it("says 'Nenhum cliente foi criado.' when nothing entered", () => {
    expect(customerResultTexts(plan, null).title).toBe(
      "Nenhum cliente foi criado."
    );
  });
});

describe("AC-CD1-10: the words", () => {
  const read: CustomerFileRead = readCustomerFile(encode(`${HEADER}\nA;1;;\n`));

  it("never says 'sincronizar' (or a form of it) in the texts of the model", () => {
    const plan = planCustomerImport(
      read as Extract<CustomerFileRead, { kind: "ok" }>,
      []
    );
    const texts = [
      customerDurationText(3, 7000),
      ...customerPreviewCounts(plan),
      JSON.stringify(customerResultTexts(plan, null)),
      customerTemplateCsv(),
    ];
    for (const text of texts) {
      expect(text.toLowerCase()).not.toContain("sincroniz");
    }
  });

  it("writes the template with the four columns and no example row", () => {
    expect(customerTemplateCsv()).toBe(
      "\uFEFFNome;Telefone;E-mail;Observações\r\n"
    );
  });

  it("says the time of the run from the pace, and that a repeated file does not repeat the ones that entered", () => {
    expect(customerDurationText(500, 7000)).toContain("cerca de 59 minutos");
    expect(customerDurationText(1, 7000)).toContain(
      "1 cliente leva cerca de 1 minuto"
    );
    expect(customerDurationText(3, 7000)).toContain(
      "quem já entrou não é repetido"
    );
  });
});
