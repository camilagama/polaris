/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * Where the "·" of a support line falls once the line wraps: it must never be the first or the last visible
 * character of a rendered line. Measured at 320, 360, 760, 1024 and 1280 px on the two lines that join their facts with a dot inside
 * running text: the recurring-rule line of Despesas ("Mensal · Categoria · Próxima: …") and the line of a possible
 * duplicate in the customer form ("telefone · e-mail"). Each screen is read with several lengths of the facts, so
 * some wrap right at a dot.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const DAY = NOW.toISOString();
const NARROW = 760;
const WIDTHS = [320, 360, 760, 1024, 1280] as const;
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

type Handler = (route: Route) => Promise<void>;

type DotPlace = "start" | "end" | "middle" | "alone";

interface Glyph {
  dot: boolean;
  left: number;
  top: number;
}

interface Paragraph {
  glyphs: Glyph[];
  text: string;
}

interface LineReading {
  dots: DotPlace[];
  lines: number;
  text: string;
}

const USE_EXISTING = /^Usar existente:/;
const WHITESPACE = /\s+/g;

/**
 * One rect per visible character of every paragraph matched by `selector`. A character outside the box of an
 * ancestor that clips sideways (`overflow-x` other than visible; a box that only scrolls up and down hides nothing here) is not visible, so a dot that hangs out of a clipped box is
 * left out, as it is for the eye.
 */
function readParagraphs(page: Page, selector: string): Promise<Paragraph[]> {
  return page.evaluate((query) => {
    const clipsOf = (node: Node) => {
      const rects: DOMRect[] = [];
      let element = node.parentElement;
      while (element && element !== document.body) {
        const style = getComputedStyle(element);
        if (style.overflowX !== "visible") {
          rects.push(element.getBoundingClientRect());
        }
        element = element.parentElement;
      }
      return rects;
    };
    const within = (rect: DOMRect, clip: DOMRect) =>
      rect.left >= clip.left - 0.5 && rect.right <= clip.right + 0.5;
    const glyphsOf = (paragraph: Element) => {
      const glyphs: { dot: boolean; left: number; top: number }[] = [];
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? "";
        const clips = clipsOf(node);
        for (const [index, char] of Array.from(text).entries()) {
          if (char.trim() === "") {
            continue;
          }
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + 1);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && clips.every((clip) => within(rect, clip))) {
            glyphs.push({
              dot: char === "·",
              left: rect.left,
              top: Math.round(rect.top),
            });
          }
        }
      }
      return glyphs;
    };
    return Array.from(document.querySelectorAll(query)).map((paragraph) => ({
      glyphs: glyphsOf(paragraph),
      text: paragraph.textContent ?? "",
    }));
  }, selector);
}

function placeOf(line: Glyph[], index: number): DotPlace {
  const first = line.slice(0, index).every((other) => other.dot);
  const last = line.slice(index + 1).every((other) => other.dot);
  if (first && last) {
    return "alone";
  }
  if (first) {
    return "start";
  }
  return last ? "end" : "middle";
}

function classify({ glyphs, text }: Paragraph): LineReading {
  const lines = new Map<number, Glyph[]>();
  for (const glyph of glyphs) {
    lines.set(glyph.top, [...(lines.get(glyph.top) ?? []), glyph]);
  }
  const dots: DotPlace[] = [];
  for (const line of lines.values()) {
    const ordered = [...line].sort((a, b) => a.left - b.left);
    for (const [index, glyph] of ordered.entries()) {
      if (glyph.dot) {
        dots.push(placeOf(ordered, index));
      }
    }
  }
  return {
    dots,
    lines: lines.size,
    text: text.replace(WHITESPACE, " ").trim(),
  };
}

async function readDots(page: Page, selector: string) {
  return (await readParagraphs(page, selector)).map(classify);
}

function report(label: string, width: number, readings: LineReading[]) {
  const places = readings.map(
    (reading) =>
      `${reading.dots.join(" e ") || "nenhum"} em ${reading.lines} linha(s): ${reading.text}`
  );
  console.log(`[ponto] ${label} a ${width} px\n  ${places.join("\n  ")}`);
}

function expectNoDotAtTheEdge(
  label: string,
  width: number,
  readings: LineReading[]
) {
  const broken = readings.filter((reading) =>
    reading.dots.some((place) => place !== "middle")
  );
  expect(
    broken.map((reading) => `${reading.dots.join(" e ")}: ${reading.text}`),
    `${label} a ${width} px: o "·" começa ou termina linha`
  ).toEqual([]);
  if (width < NARROW) {
    expect(
      readings.some((reading) => reading.lines > 1),
      `${label} a ${width} px: nenhuma linha quebrou, a medida não prova nada`
    ).toBe(true);
  }
  const missing = readings.filter(
    (reading) =>
      reading.lines === 1 &&
      reading.dots.length !== reading.text.split(" · ").length - 1
  );
  expect(
    missing.map((reading) => reading.text),
    `${label} a ${width} px: os fatos cabem na mesma linha e falta o "·" entre eles`
  ).toEqual([]);
}

async function signIn(page: Page) {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
}

async function answerRpc(page: Page, answers: Record<string, Handler>) {
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
    }
    const handler = answers[procedure];
    return handler ? handler(route) : route.abort("internetdisconnected");
  });
}

const CATEGORY_NAMES = [
  "Aluguel",
  "Material de embalagem",
  "Material de embalagem e limpeza",
  "Material de embalagem e limpeza do ateliê",
  "Frete e transporte de mercadoria importada",
  "Taxas de cartão e de plataforma de venda",
  "Marketing digital e anúncios pagos",
  "Contabilidade e assessoria fiscal mensal",
];
const FREQUENCIES = [
  ["monthly", "Todo mês"],
  ["weekly", "Toda semana"],
  ["yearly", "Todo ano"],
] as const;
const NEXT_OCCURRENCE = "Próxima: 14/11/2026";

const categories = CATEGORY_NAMES.map((name, index) => ({
  archivedAt: null,
  createdAt: DAY,
  groupKey: "operational",
  id: uuid(index + 1),
  name,
  organizationId: ORGANIZATION.id,
  status: "active",
  systemKey: null,
  updatedAt: DAY,
  version: 1,
}));

const rules = CATEGORY_NAMES.flatMap((name, index) =>
  FREQUENCIES.map(([frequency], order) => ({
    amount: "150.00",
    archivedAt: null,
    categoryGroup: "operational",
    categoryId: uuid(index + 1),
    categoryName: name,
    createdAt: DAY,
    description: `Despesa fixa ${index + 1}${frequency[0]}`,
    endsOn: null,
    frequency,
    generatedCount: 1,
    id: uuid(100 + index * 3 + order),
    nextOccurrenceOn: "2026-11-14",
    organizationId: ORGANIZATION.id,
    payee: null,
    startsOn: "2026-10-14",
    status: "active",
    updatedAt: DAY,
    version: 1,
  }))
);

const ruleTexts = CATEGORY_NAMES.flatMap((name) =>
  FREQUENCIES.map(([, label]) => `${label} · ${name} · ${NEXT_OCCURRENCE}`)
);

for (const width of WIDTHS) {
  test(`Despesas recorrentes: onde o "·" cai na linha de apoio das regras a ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width });
    await signIn(page);
    await answerRpc(page, {
      "expense/list": (route) =>
        route.fulfill(
          rpc({ count: 0, expenses: [], nextCursor: null, total: "0.00" })
        ),
      "expense/listCategories": (route) => route.fulfill(rpc({ categories })),
      "expense/listRules": (route) => route.fulfill(rpc({ rules })),
    });
    await page.goto("/expenses");
    await page.getByRole("tab", { name: "Recorrentes" }).click();
    await expect(page.locator("[data-rule-id]")).toHaveCount(rules.length);

    const readings = (await readDots(page, "[data-rule-id] > div > p")).filter(
      (reading) => reading.text.includes("Próxima")
    );
    expect(readings).toHaveLength(rules.length);
    expect(readings.every((reading) => reading.lines > 0)).toBe(true);
    expect(
      readings.map((reading) => reading.text),
      "o texto lido traz os pontos entre os fatos, como o leitor de tela o recebe"
    ).toEqual(ruleTexts);
    report("regras recorrentes", width, readings);
    expectNoDotAtTheEdge("regras recorrentes", width, readings);
  });
}

const EMAILS = [
  "a@b.co",
  "ana.lima@exemplo.com",
  "caio.prado.de.almeida.junior@exemplo.com",
  "mariafernanda.albuquerque@exemplo.com.br",
  "mariafernanda.albuquerque.de.souza.cavalcanti@exemplo.com.br",
];
const PHONES = ["1133334444", "11912345678"];
/** The same two phones as the notice writes them, in the same order. */
const SHOWN_PHONES = ["(11) 3333-4444", "(11) 91234-5678"];

const candidates = EMAILS.flatMap((email, index) =>
  PHONES.map((phone, order) => ({
    customer: {
      anonymizedAt: null,
      archivedAt: null,
      createdAt: DAY,
      email,
      id: uuid(200 + index * 2 + order),
      name: `Cliente ${index + 1}${order + 1}`,
      notes: null,
      organizationId: ORGANIZATION.id,
      phone,
      status: "active",
      updatedAt: DAY,
      version: 1,
    },
    matchedBy: ["phone"],
  }))
);

for (const width of WIDTHS) {
  test(`Clientes: onde o "·" cai na linha de telefone e e-mail do possível repetido a ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width });
    await signIn(page);
    await answerRpc(page, {
      "customer/findPossibleDuplicates": (route) =>
        route.fulfill(rpc({ matches: candidates })),
      "customer/list": (route) => route.fulfill(rpc({ customers: [] })),
    });
    await page.goto("/customers");
    await page.getByRole("button", { name: "Novo cliente" }).click();
    await page.getByLabel("Nome", { exact: true }).fill("Bia Souza");
    await page.getByLabel("Telefone").fill("11900000002");
    await page.getByRole("button", { name: "Cadastrar cliente" }).click();
    await expect(page.getByRole("button", { name: USE_EXISTING })).toHaveCount(
      candidates.length
    );

    const readings = (
      await readDots(page, "#customer-duplicate-heading ~ ul li p")
    ).filter((reading) => reading.text.includes("@"));
    expect(readings).toHaveLength(candidates.length);
    expect(readings.every((reading) => reading.lines > 0)).toBe(true);
    expect(
      readings.map((reading) => reading.text),
      "o texto lido traz os pontos entre os fatos, como o leitor de tela o recebe"
    ).toEqual(
      EMAILS.flatMap((email) =>
        SHOWN_PHONES.map((phone) => `${phone} · ${email}`)
      )
    );
    report("possíveis repetidos", width, readings);
    expectNoDotAtTheEdge("possíveis repetidos", width, readings);
  });
}
