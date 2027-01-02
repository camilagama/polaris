/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  DETAIL_SALE_ID,
  openSaleAction,
  saleDetailAnswers,
} from "../e2e-pwa/sale-detail-fixture";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  type ReflowPointer,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The warning of a similar customer: the phone never breaks, the e-mail breaks only when it is wider than the whole
 * line, and "Usar existente" goes under the data when they do not fit whole beside it.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const CREATED_AT = new Date(NOW.getTime() - 86_400_000).toISOString();
const PHONE = "(11) 90000-0001";
const EMAIL = "ana.lima@exemplo.invalid";
const LONG_LOCAL = "ana.lima.de.albuquerque";
const LONG_EMAIL = `${LONG_LOCAL}@exemplo.invalid`;
const USE_EXISTING = "Usar existente: Ana Lima";
/** Half of the 44 px of a finger, less one: a point this far from the middle of the button still touches it. */
const TOUCH_REACH = 21;

const customer = (email: string) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: CREATED_AT,
  email,
  id: "0199c2d0-0000-7000-8000-000000000901",
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: CREATED_AT,
  version: 1,
});

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function serve(page: Page, answers: Record<string, unknown>) {
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    const found = answers[procedure];
    return found === undefined
      ? route.abort("internetdisconnected")
      : route.fulfill(rpc(found));
  });
  await page.clock.setFixedTime(NOW);
}

const duplicates = (email: string) => ({
  "customer/findPossibleDuplicates": {
    matches: [{ customer: customer(email), matchedBy: ["phone"] }],
  },
  "organization/listMine": { organizations: [ORGANIZATION] },
});

/** Fills the new customer and asks to save: the server answers with one that looks like it. */
async function askToRegister(form: Locator) {
  await form.getByLabel("Nome").fill("Ana L.");
  await form.getByLabel("Telefone", { exact: true }).fill("11900000001");
  await form.getByRole("button", { name: "Cadastrar cliente" }).click();
  await expect(form.getByRole("button", { name: USE_EXISTING })).toBeVisible();
}

async function openWarning(
  page: Page,
  { email = EMAIL, font, width }: Case & { email?: string }
) {
  await openReflowViewport(page, { fontPixels: font, width });
  await serve(page, {
    ...duplicates(email),
    "customer/list": { customers: [] },
  });
  await page.goto("/customers");
  await page.getByRole("button", { name: "Novo cliente" }).click();
  await expectReflowFont(page, font);
  const form = page.getByRole("dialog");
  await askToRegister(form);
  return form;
}

interface Case {
  font: number;
  width: number;
}

/**
 * The warning as it is drawn: the text of each line that holds a piece of the phone or of the e-mail, and where the
 * button stands against the box of the data.
 */
function measure(form: Locator, email: string) {
  return form
    .getByRole("listitem")
    .filter({ hasText: "Ana Lima" })
    .evaluate(
      (row, wanted) => {
        const chars: { char: string; top: number }[] = [];
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (const [index, char] of [...(node.textContent ?? "")].entries()) {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + 1);
            chars.push({
              char,
              top: range.getClientRects()[0]?.top ?? Number.NaN,
            });
          }
        }
        const text = chars.map(({ char }) => char).join("");
        const linesOf = (value: string) => {
          const start = text.indexOf(value);
          if (start < 0) {
            return [];
          }
          const lines: string[] = [];
          let last = Number.NEGATIVE_INFINITY;
          for (const { char, top } of chars.slice(
            start,
            start + value.length
          )) {
            // a space that ends a line has no box of its own
            if (Number.isNaN(top)) {
              continue;
            }
            if (top > last + 2) {
              lines.push("");
              last = top;
            }
            lines[lines.length - 1] += char;
          }
          return lines;
        };
        const box = (item: Element | null) => {
          const rect = item?.getBoundingClientRect();
          return {
            bottom: rect?.bottom ?? Number.NaN,
            left: rect?.left ?? Number.NaN,
            right: rect?.right ?? Number.NaN,
            top: rect?.top ?? Number.NaN,
          };
        };
        return {
          button: box(row.querySelector('[data-slot="button"]')),
          data: box(row.firstElementChild),
          email: linesOf(wanted.email),
          phone: linesOf(wanted.phone),
          row: box(row),
        };
      },
      { email, phone: PHONE }
    );
}

async function expectButtonWhole(
  page: Page,
  form: Locator,
  pointer: ReflowPointer
) {
  const button = form.getByRole("button", { name: USE_EXISTING });
  await button.scrollIntoViewIfNeeded();
  await assertNothingClipped(form);
  await assertNoPageScroll(page);
  if (pointer === "coarse") {
    const reached = await button.evaluate((element, reach) => {
      const { height, left, top, width } = element.getBoundingClientRect();
      const x = left + width / 2;
      const middle = top + height / 2;
      return [middle - reach, middle + reach].map(
        (y) => document.elementFromPoint(x, y) === element
      );
    }, TOUCH_REACH);
    expect(reached, "a área de toque de 44 px").toEqual([true, true]);
  }
}

async function expectStacked(
  page: Page,
  form: Locator,
  pointer: ReflowPointer,
  emailLines: number
) {
  await expectButtonWhole(page, form, pointer);
  const found = await measure(form, EMAIL);
  expect(found.phone, "o telefone não parte").toEqual([PHONE]);
  expect(found.email.length, found.email.join(" | ")).toBeGreaterThan(0);
  expect(found.email.length, found.email.join(" | ")).toBeLessThanOrEqual(
    emailLines
  );
  expect(found.button.top, "o botão desce").toBeGreaterThanOrEqual(
    found.data.bottom - 0.5
  );
  expect(found.button.right).toBeLessThanOrEqual(found.row.right + 0.5);
}

reflowTest(
  "a 320 px com letra de 16 px o telefone e o e-mail leem inteiros e 'Usar existente' desce",
  async ({ page, pointer }) => {
    const form = await openWarning(page, { font: 16, width: 320 });
    await expectStacked(page, form, pointer, 1);
  }
);

reflowTest(
  "a 320 px com letra de 20 px o telefone não parte, o e-mail ocupa até duas linhas e 'Usar existente' desce",
  async ({ page, pointer }) => {
    const form = await openWarning(page, { font: 20, width: 320 });
    await expectStacked(page, form, pointer, 2);
  }
);

reflowTest(
  "a 320 px um e-mail maior que a linha quebra antes do '@' e não alarga o diálogo",
  async ({ page, pointer }) => {
    const form = await openWarning(page, {
      email: LONG_EMAIL,
      font: 20,
      width: 320,
    });
    await expectButtonWhole(page, form, pointer);
    const found = await measure(form, LONG_EMAIL);
    expect(found.phone).toEqual([PHONE]);
    expect(found.email.length).toBeGreaterThan(1);
    expect(found.email.join("")).toBe(LONG_EMAIL);
    expect(found.email.at(-1)).toBe("@exemplo.invalid");
    expect(found.data.right).toBeLessThanOrEqual(found.row.right + 0.5);
  }
);

for (const width of [360, 1280]) {
  reflowTest(
    `a ${width} px 'Usar existente' segue ao lado dos dados`,
    async ({ page, pointer }) => {
      const form = await openWarning(page, { font: 16, width });
      await expectButtonWhole(page, form, pointer);
      const found = await measure(form, EMAIL);
      expect(found.phone).toEqual([PHONE]);
      expect(found.email).toEqual([EMAIL]);
      expect(found.button.left, "o botão ao lado").toBeGreaterThanOrEqual(
        found.data.right - 0.5
      );
      expect(found.button.top).toBeLessThan(found.data.bottom);
      expect(found.button.bottom).toBeGreaterThan(found.data.top);
    }
  );
}

reflowTest(
  "a 320 px com letra de 20 px o aviso dentro de 'Trocar cliente' também desce o botão",
  async ({ page, pointer }) => {
    await openReflowViewport(page);
    await serve(page, {
      ...saleDetailAnswers({ withReturn: true }),
      ...duplicates(EMAIL),
      "customer/list": { customers: [] },
    });
    await page.goto(`/sales/detail?saleId=${DETAIL_SALE_ID}`);
    await expect(page.locator("[data-sale-customer]")).toBeVisible();
    await expectReflowFont(page, 20);
    await openSaleAction(page, "Trocar cliente");
    // by their content: the dialog under another leaves the accessibility tree
    const dialogs = page.locator('[data-slot="dialog-content"]');
    await dialogs
      .filter({ hasText: "Trocar cliente" })
      .getByRole("button", { exact: true, name: "Novo cliente" })
      .click();
    const form = dialogs.filter({ hasText: "Cadastrar cliente" });
    await askToRegister(form);
    await expectStacked(page, form, pointer, 2);
  }
);
