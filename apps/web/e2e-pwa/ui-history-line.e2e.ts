/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import {
  historyStates,
  LONG_ITEM_NAME,
  WORST_CUSTOMER_NAME,
} from "./ui-history-states";

/**
 * The row of a sale in the history: the customer is the title ("Sem cliente" when there is none) with the badges of
 * the sale beside it, and under it one line of support, "data · hora · forma de pagamento · o que foi vendido" (the
 * name of the first item and "e mais N itens"; only the count when the read has no name). With a connection
 * the row is a link that ends in a chevron. On a phone the support line wraps instead of cutting, every piece keeping
 * the dot that follows it (a line never starts with the dot), and only the end of a customer's or item's name wider
 * than the line is cut with an ellipsis. Nothing reaches the total. The date and the time are one piece in `RowBody`
 * (`sale-history-list.tsx`) joined by a comma and a no-break space, so a dot never starts a line and the
 * date and the time never split at 320 to 360 px with the usual total. Without a connection the row is plain text, with no link and no
 * chevron. A row without a customer keeps the avatar place with a person icon.
 */
const LONG_NAME =
  "Maria Aparecida da Conceição Albuquerque de Oliveira Santos Filho";
const DATE_AND_TIME = /^\d\d\/\d\d\/\d{4},\s\d\d:\d\d\s·$/;
const DATE_WITH_NBSP = /^\d\d\/\d\d\/\d{4},\u00A0\d\d:\d\d\u00A0·$/;
const WIDTHS = [320, 359, 360];
const ROW_NAMES = [
  /^Ângela Souza Confirmada 14\/10\/2026,\s\d\d:\d\d\s·\sPix · Boné R\$/,
  /^Sem cliente Cancelada 14\/10\/2026,\s\d\d:\d\d\s·\sDinheiro · Camiseta · Azul \/ M e mais 1 item R\$/,
  // the whole name of the item, the part the ellipsis hides included
  new RegExp(
    `^Maria Aparecida.* Confirmada Com devoluções 14/10/2026,\\s\\d\\d:\\d\\d\\s·\\sCrédito · ${LONG_ITEM_NAME} e mais 2 itens`
  ),
  /^Sem cliente Confirmada Retroativa 10\/10\/2026,\s\d\d:\d\d\s·\sPix · 2 itens/,
];
const DASH_ALONE = /(?:^|\s)[–—-](?:\s|$)/u;

test.use({ hasTouch: true, isMobile: true });

const lineCount = (element: Element) => {
  const height = Number.parseFloat(getComputedStyle(element).lineHeight);
  return { height, lines: element.getBoundingClientRect().height / height };
};

for (const width of WIDTHS) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { height: 740, width } });

    test("com conexão, só o fim dos nomes longos (cliente e item) é cortado, o método e os itens ficam inteiros e antes do total, e a linha termina no chevron", async ({
      page,
    }) => {
      await historyStates.list(page);
      const row = page.getByRole("link").filter({ hasText: LONG_NAME });
      const name = row.getByText(LONG_NAME, { exact: true });
      await expect(name).toBeVisible();
      const method = row.getByText("Crédito ·", { exact: true });
      const items = row.getByText("e mais 2 itens", { exact: true });
      const itemName = row.getByText(LONG_ITEM_NAME, { exact: true });
      const cuts = await Promise.all(
        [name, itemName].map((text) =>
          text.evaluate((el) => el.scrollWidth > el.clientWidth)
        )
      );
      expect(cuts).toEqual([true, true]);
      const itemLine = await itemName.evaluate(lineCount);
      expect(itemLine.lines).toBeLessThan(1.05);
      const whole = await Promise.all(
        [method, items].map((piece) =>
          piece.evaluate((el) => el.scrollWidth <= el.clientWidth)
        )
      );
      expect(whole).toEqual([true, true]);
      const nameBox = await name.boundingBox();
      const totalBox = await row.getByText("1.234,50").boundingBox();
      const chevron = row.locator("svg[aria-hidden='true']").last();
      await expect(chevron).toBeVisible();
      const chevronBox = await chevron.boundingBox();
      expect(nameBox).not.toBeNull();
      expect(totalBox).not.toBeNull();
      expect(chevronBox).not.toBeNull();
      expect(nameBox?.width ?? 0).toBeGreaterThan(0);
      const right = (box: typeof nameBox) => (box?.x ?? 0) + (box?.width ?? 0);
      expect(right(nameBox)).toBeLessThanOrEqual(totalBox?.x ?? 0);
      const pieceBoxes = await Promise.all(
        [method, itemName, items].map((piece) => piece.boundingBox())
      );
      for (const box of pieceBoxes) {
        expect(right(box)).toBeLessThanOrEqual(totalBox?.x ?? 0);
      }
      expect(right(totalBox)).toBeLessThanOrEqual(chevronBox?.x ?? 0);
    });

    for (const customer of [WORST_CUSTOMER_NAME, "Ana Lima"]) {
      test(`no pior caso (${customer.split(" ")[0]}, Transferência, 12 itens, R$ 12.345,67) a linha de apoio não toca o valor nem o chevron (só os nomes são cortados; o método e os itens ficam inteiros)`, async ({
        page,
      }) => {
        await historyStates.worstCase(page);
        const row = page
          .getByRole("link")
          .filter({ hasText: customer })
          .filter({ hasText: "Transferência" });
        const name = row.getByText(customer, { exact: true });
        const method = row.getByText("Transferência ·", { exact: true });
        const items = row.getByText("e mais 11 itens", { exact: true });
        await expect(method).toBeVisible();
        const whole = await Promise.all(
          [method, items].map((piece) =>
            piece.evaluate((el) => el.scrollWidth <= el.clientWidth)
          )
        );
        expect(whole).toEqual([true, true]);
        const chevron = row.locator("svg[aria-hidden='true']").last();
        const [nameBox, methodBox, itemsBox, total, chevronBox] =
          await Promise.all([
            name.boundingBox(),
            method.boundingBox(),
            items.boundingBox(),
            row.getByText("12.345,67").boundingBox(),
            chevron.boundingBox(),
          ]);
        for (const box of [nameBox, methodBox, itemsBox, total, chevronBox]) {
          expect(box).not.toBeNull();
        }
        const right = (box: typeof nameBox) =>
          (box?.x ?? 0) + (box?.width ?? 0);
        for (const box of [nameBox, methodBox, itemsBox]) {
          expect(right(box)).toBeLessThanOrEqual(total?.x ?? 0);
        }
        expect(right(total)).toBeLessThanOrEqual(chevronBox?.x ?? 0);
        expect(nameBox?.width ?? 0).toBeGreaterThan(30);
      });
    }

    test("um nome curto aparece inteiro, e a data e a hora cabem em uma linha, inteiras, em toda venda", async ({
      page,
    }) => {
      await historyStates.list(page);
      const name = page
        .getByRole("link")
        .filter({ hasText: "Ângela Souza" })
        .getByText("Ângela Souza", { exact: true });
      expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
        false
      );
      const dates = page
        .getByRole("list", { exact: true, name: "Vendas" })
        .getByText(DATE_AND_TIME);
      expect(await dates.count()).toBe(4);
      const measures = await Promise.all(
        (await dates.all()).map((date) => date.evaluate(lineCount))
      );
      for (const measured of measures) {
        expect(measured.height).toBeGreaterThan(0);
        expect(measured.lines).toBeLessThan(1.05);
      }
      const texts = await dates.allTextContents();
      expect(texts).toHaveLength(4);
      for (const text of texts) {
        expect(text).toMatch(DATE_WITH_NBSP);
      }
    });
  });
}

for (const width of [320, 360]) {
  test.describe(`total de sete dígitos em ${width} px`, () => {
    test.use({ viewport: { height: 740, width } });

    test("a data com a hora não perde o fim: se não cabe, a hora desce inteira depois da vírgula", async ({
      page,
    }) => {
      await historyStates.wideTotal(page);
      const row = page.getByRole("link").filter({ hasText: "Ana Lima" });
      const date = row.getByText(DATE_AND_TIME);
      await expect(date).toBeVisible();
      expect(
        await date.evaluate((el) => el.scrollWidth <= el.clientWidth)
      ).toBe(true);
      expect(await date.textContent()).toMatch(DATE_WITH_NBSP);
      const total = await row.getByText("1.234.567,89").boundingBox();
      const box = await date.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        total?.x ?? 0
      );
    });
  });
}

test.describe("em 360 px", () => {
  test.use({ viewport: { height: 740, width: 360 } });

  test("sem cliente, a linha diz 'Sem cliente' sem o prefixo 'Cliente:'", async ({
    page,
  }) => {
    await historyStates.list(page);
    await expect(page.getByText("Sem cliente").first()).toBeVisible();
    await expect(page.getByText("Dinheiro ·", { exact: true })).toBeVisible();
    await expect(page.getByText("Cliente: ")).toHaveCount(0);
    await expect(
      page.getByText("Da mais recente para a mais antiga")
    ).toHaveCount(0);
  });

  test("sem conexão, a linha é só texto: sem link e sem chevron", async ({
    page,
  }) => {
    await historyStates.offline(page);
    const rows = page
      .getByRole("list", { exact: true, name: "Vendas" })
      .getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    await expect(
      page.getByRole("list", { exact: true, name: "Vendas" }).getByRole("link")
    ).toHaveCount(0);
    await expect(
      page
        .getByRole("list", { exact: true, name: "Vendas" })
        .locator("svg.lucide-chevron-right")
    ).toHaveCount(0);
  });
});

for (const [width, height] of [
  [360, 740],
  [1280, 800],
] as const) {
  test.describe(`avatar vazio em ${width} px`, () => {
    test.use({ viewport: { height, width } });

    test("sem cliente o círculo traz o ícone de pessoa, o nome é 'Sem cliente' e o texto começa no mesmo x das linhas com avatar", async ({
      page,
    }) => {
      await historyStates.list(page);
      const links = page
        .getByRole("list", { exact: true, name: "Vendas" })
        .getByRole("link");
      const withCustomer = links.filter({ hasText: "Ângela Souza" });
      const without = links.filter({ hasText: "Sem cliente" });
      await expect(withCustomer).toHaveCount(1);
      expect(await without.count()).toBeGreaterThan(1);
      const startOf = async (row: typeof withCustomer) => {
        const box = await row.getByText(DATE_AND_TIME).boundingBox();
        expect(box).not.toBeNull();
        return box?.x ?? Number.NaN;
      };
      const reference = await startOf(withCustomer);
      const rows = await without.all();
      const starts = await Promise.all(rows.map(startOf));
      for (const start of starts) {
        expect(Math.abs(start - reference)).toBeLessThanOrEqual(1);
      }
      const circles = await Promise.all(
        rows.map(async (row) => {
          const circle = row.locator("span[aria-hidden='true']").first();
          return {
            filled: await circle.evaluate(
              (el) =>
                getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)"
            ),
            icon: await circle.locator("svg").count(),
            text: (await circle.innerText()).trim(),
            width: (await circle.boundingBox())?.width ?? 0,
            whole: await row.innerText(),
          };
        })
      );
      for (const circle of circles) {
        expect(circle.width).toBeGreaterThan(0);
        expect(circle.text).toBe("");
        expect(circle.icon).toBe(1);
        expect(circle.filled).toBe(true);
        expect(circle.whole).not.toMatch(DASH_ALONE);
      }
    });
  });
}

/**
 * The state "Confirmada" is the ordinary one: nearly every row has it, so as a badge on all of them it hides the few
 * rows that are not. In the list it is only text for the screen reader, in the name of the row, where the badge was;
 * the other states stay as badges. The value and the chevron end at the same x in a row with a badge and in one
 * without. Where the badge wraps under the date (a phone) the row without it is shorter; it is never taller, and on
 * a wide screen both are as tall.
 */
for (const [width, height] of [
  [360, 740],
  [1280, 800],
] as const) {
  test.describe(`selo de estado em ${width} px`, () => {
    test.use({ viewport: { height, width } });

    test("só a venda fora do comum tem selo visível, e o nome de cada linha traz o estado, Confirmada incluso", async ({
      page,
    }) => {
      await historyStates.list(page);
      const list = page.getByRole("list", {
        exact: true,
        name: "Vendas",
      });
      await expect(list.getByRole("link")).toHaveCount(4);
      await expect(list.locator("[data-slot='badge']")).toHaveText([
        "Cancelada",
        "Com devoluções",
        "Retroativa",
      ]);
      await Promise.all(
        ROW_NAMES.map((name) =>
          expect(list.getByRole("link", { name })).toHaveCount(1)
        )
      );
    });

    test("o valor e o chevron ficam no mesmo x com e sem selo, e a linha sem selo nunca é mais alta", async ({
      page,
    }) => {
      await historyStates.list(page);
      const links = page
        .getByRole("list", { exact: true, name: "Vendas" })
        .getByRole("link");
      const withoutBadge = links.filter({ hasText: "Ângela Souza" });
      const withBadge = links.filter({ hasText: "Cancelada" });
      await expect(withoutBadge.locator("[data-slot='badge']")).toHaveCount(0);
      await expect(withBadge.locator("[data-slot='badge']")).toHaveCount(1);
      const measure = async (row: typeof withBadge, total: string) => {
        const [value, chevron, box] = await Promise.all([
          row.getByText(total).boundingBox(),
          row.locator("svg[aria-hidden='true']").last().boundingBox(),
          row.boundingBox(),
        ]);
        expect(value).not.toBeNull();
        expect(chevron).not.toBeNull();
        expect(box).not.toBeNull();
        return {
          chevronRight: (chevron?.x ?? 0) + (chevron?.width ?? 0),
          height: box?.height ?? 0,
          valueRight: (value?.x ?? 0) + (value?.width ?? 0),
        };
      };
      const plain = await measure(withoutBadge, "219,90");
      const badged = await measure(withBadge, "20,00");
      expect(Math.abs(plain.chevronRight - badged.chevronRight)).toBeLessThan(
        0.5
      );
      expect(plain.chevronRight - plain.valueRight).toBeGreaterThan(0);
      expect(plain.height).toBeLessThanOrEqual(badged.height + 0.5);
      if (width >= 760) {
        expect(Math.abs(plain.height - badged.height)).toBeLessThan(0.5);
      }
    });
  });
}
