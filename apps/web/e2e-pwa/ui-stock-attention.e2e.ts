/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { attentionStates } from "./ui-device-states";
import { axeFaults } from "./ui-guardrails/measures";
import { NEAR_MIDNIGHT_STORE_DAY, stockStates } from "./ui-stock-states";
import { waitForAnimationsToEnd } from "./wait-for-animations";

const DISCARD_CONFIRMATION = /^Confirmar descarte de /;

/**
 * "Precisa de ação" on Estoque and Pendências, and the texts of Estoque: each link of the strip applies its filter
 * without leaving the screen; the strip is not there with nothing to do or without a connection; the help in the title
 * opens by click; the movement panel opened in a row does not repeat the balance the row says, and says the date of the last movement in the review online; axe
 * finds nothing on either screen.
 */
const JEANS_PANEL = /^Saldo atual: 3 · custo médio R\$ 62,40$/;
const LAST_MOVEMENT_DATE = /^\d{2}\/\d{2}(\/\d{4})?, \d{2}:\d{2}$/;
const DATE_BUTTON = /^Data/;
const CONFIRM_BUTTON = /^Confirmar/;
const RECEIVE_JEANS = /^Receber estoque de Calça jeans/;
const RECEIVE_SHIRT = /^Receber estoque de Camiseta/;
const DEVICE_PANEL = /Saldo do aparelho: \d+ · custo médio só com conexão/;
const LAST_MOVEMENT = /último movimento/;
const strip = (page: Page) => page.locator('[data-slot="action-strip"]');

const bar = (page: Page) =>
  page.getByRole("search", { exact: true, name: "Filtrar estoque" });

/** The pills of the bar in order, named as their buttons name them (a filter the person can still edit ends in ", editar"). */
async function expectPills(page: Page, pills: string[]) {
  await expect
    .poll(() =>
      bar(page)
        .locator('[data-slot="filter-pill"]')
        .evaluateAll((frames) =>
          frames.map((frame) => {
            const editor = frame.querySelector(
              'button:not([aria-label^="Tirar"])'
            );
            return editor
              ? (editor.getAttribute("aria-label") ?? "").replace(
                  ", editar",
                  ""
                )
              : (frame.firstElementChild?.textContent ?? "").trim();
          })
        )
    )
    .toEqual(pills);
}

/** Turns a yes-or-no filter on from its own item in the "Filtrar" menu: two touches, no second panel; the menu closes and the focus goes back to "Filtrar". */
async function toggleFilter(page: Page, name: string) {
  const open = bar(page).getByRole("button", { exact: true, name: "Filtrar" });
  await open.click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitemcheckbox", { name: new RegExp(`^${name}`) })
    .click();
  await expect(page.getByRole("menu", { name: "Filtrar por" })).toHaveCount(0);
  await expect(open).toBeFocused();
}

/** Chooses a field in the "Filtrar" menu and the option in its editor. */
async function addFilter(page: Page, field: string, option: string) {
  await bar(page).getByRole("button", { exact: true, name: "Filtrar" }).click();
  await page
    .getByRole("menu", { name: "Filtrar por" })
    .getByRole("menuitem", { name: new RegExp(`^${field}`) })
    .click();
  const editor = page.getByRole("dialog", { name: field });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { exact: true, name: option }).click();
  const apply = editor.getByRole("button", { exact: true, name: "Aplicar" });
  if ((await apply.count()) > 0) {
    await apply.click();
  }
  await expect(editor).toHaveCount(0);
}

/** A pill fades in at the full level of motion, and axe reads the text of a half-faded one as low contrast. */
async function expectPillsOpaque(page: Page, count: number) {
  await expect
    .poll(() =>
      bar(page)
        .locator('[data-slot="filter-pill"]')
        .evaluateAll((frames) =>
          frames.map((frame) => getComputedStyle(frame).opacity)
        )
    )
    .toEqual(new Array(count).fill("1"));
}

test.describe("Estoque, Precisa de ação", () => {
  test("a faixa diz os números e cada link aplica o seu filtro", async ({
    page,
  }) => {
    await stockStates.list(page);
    await expect(strip(page)).toContainText(
      "Precisa de ação1 item sem saldo · 1 sem custo"
    );
    const rows = page.getByRole("list", { name: "Saldos em estoque" });

    await strip(page).getByRole("link", { name: "1 item sem saldo" }).click();
    await expectPills(page, ["Saldo: Sem saldo"]);
    await expect(rows.getByRole("listitem")).toHaveCount(1);
    await expect(rows).toContainText("Boné aba reta");

    await strip(page).getByRole("link", { name: "1 sem custo" }).click();
    await expectPills(page, ["Custo desconhecido"]);
    await expect(rows.getByRole("listitem")).toHaveCount(1);
    await expect(rows).toContainText("Camiseta do teste");
    // the strip counts the store, not the list: it stays while a filter is on
    await expect(strip(page)).toContainText("1 item sem saldo · 1 sem custo");
  });

  test("o link da faixa limpa a busca e os arquivados, que o número não conta", async ({
    page,
  }) => {
    await stockStates.list(page);
    await page.getByLabel("Buscar no estoque").fill("jeans");
    await toggleFilter(page, "Incluir arquivados");
    await expectPills(page, ["Arquivados incluídos"]);
    await strip(page).getByRole("link", { name: "1 item sem saldo" }).click();
    await expect(page.getByLabel("Buscar no estoque")).toHaveValue("");
    await expectPills(page, ["Saldo: Sem saldo"]);
    await expect(
      page.getByRole("list", { name: "Saldos em estoque" })
    ).toContainText("Boné aba reta");
  });

  test("os links levam o mesmo endereço do Início", async ({ page }) => {
    await stockStates.list(page);
    await expect(
      strip(page).getByRole("link", { name: "1 item sem saldo" })
    ).toHaveAttribute("href", "/inventory?filtro=sem-saldo");
    await expect(
      strip(page).getByRole("link", { name: "1 sem custo" })
    ).toHaveAttribute("href", "/inventory?filtro=sem-custo");
  });

  test("sem itens a faixa não aparece, e sem conexão também não", async ({
    page,
  }) => {
    await stockStates.empty(page);
    await expect(strip(page)).toHaveCount(0);
    await stockStates.offline(page);
    await expect(strip(page)).toHaveCount(0);
  });

  test("se a leitura da faixa falha, a linha diz que os avisos estão indisponíveis", async ({
    page,
  }) => {
    await stockStates.attentionUnavailable(page);
    await expect(strip(page)).toHaveCount(0);
    await expect(
      page.getByText("Avisos do estoque indisponíveis agora.")
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Saldos em estoque" })
    ).toContainText("Camiseta do teste");
  });

  test("o subtítulo virou a ajuda do título, e a lista perdeu o Atualizado", async ({
    page,
  }) => {
    await stockStates.list(page);
    await expect(
      page.getByText("Receba, conte ou baixe", { exact: false })
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Sobre Estoque" }).click();
    await expect(page.getByRole("dialog", { name: "Estoque" })).toContainText(
      "Receber, contar e baixar mudam o saldo aqui. Venda e devolução mudam sozinhas."
    );
    await page.keyboard.press("Escape");
    await expect(
      page.getByText("4 itens · há mais", { exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Carregar mais" })
    ).toBeVisible();
    await expect(page.getByText("Atualizado", { exact: true })).toHaveCount(0);
    await expect(
      bar(page).getByRole("button", { exact: true, name: "Filtrar" })
    ).toBeVisible();
  });

  test("o painel dentro do cartão não repete o saldo e o custo, e a data do último movimento vem na revisão", async ({
    page,
  }) => {
    await stockStates.list(page);
    await page.getByRole("button", { name: RECEIVE_JEANS }).click();
    await expect(
      page.getByRole("heading", { name: "Receber estoque" })
    ).toBeVisible();
    await expect(page.getByText(JEANS_PANEL)).toHaveCount(0);
    await expect(page.getByText(LAST_MOVEMENT)).toHaveCount(0);
    await page
      .getByLabel("Custo de cada unidade", { exact: true })
      .fill("12,50");
    await page.getByRole("button", { exact: true, name: "Revisar" }).click();
    await expect(
      page.getByText("Último movimento", { exact: true })
    ).toBeVisible();
    await expect(page.getByText(LAST_MOVEMENT_DATE)).toBeVisible();
  });

  test("sem conexão o painel dentro do cartão não repete o saldo do aparelho e o aviso é o curto", async ({
    page,
  }) => {
    await stockStates.offline(page);
    await expect(
      page.getByText(
        "Saldo do aparelho. Receber, contar e baixar vão quando a conexão voltar (veja Pendências). Custo médio só com conexão."
      )
    ).toBeVisible();
    await page.getByRole("button", { name: RECEIVE_SHIRT }).first().click();
    await expect(
      page.getByRole("heading", { name: "Receber estoque" })
    ).toBeVisible();
    await expect(page.getByText(DEVICE_PANEL)).toHaveCount(0);
    await expect(page.getByText(LAST_MOVEMENT)).toHaveCount(0);
  });

  test("o axe não acusa a tela com a faixa", async ({ page }) => {
    await stockStates.list(page);
    await expect(strip(page)).toBeVisible();
    expect(await axeFaults(page)).toEqual([]);
  });

  test("o axe não acusa a barra Filtrar estoque: fechada, com o menu aberto e com pílulas", async ({
    page,
  }) => {
    await stockStates.list(page);
    const open = bar(page).getByRole("button", {
      exact: true,
      name: "Filtrar",
    });
    await expect(open).toBeVisible();
    expect(await axeFaults(page)).toEqual([]);
    await open.click();
    await expect(page.getByRole("menu", { name: "Filtrar por" })).toBeVisible();
    await waitForAnimationsToEnd(page);
    expect(await axeFaults(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await addFilter(page, "Saldo", "Sem saldo");
    await toggleFilter(page, "Incluir arquivados");
    await expectPills(page, ["Saldo: Sem saldo", "Arquivados incluídos"]);
    await expect(
      bar(page).getByRole("button", { name: "Limpar tudo" })
    ).toBeVisible();
    await expectPillsOpaque(page, 2);
    expect(await axeFaults(page)).toEqual([]);
  });

  test("o axe não acusa o menu da barra sem conexão, com o motivo do custo", async ({
    page,
  }) => {
    await stockStates.offline(page);
    await bar(page)
      .getByRole("button", { exact: true, name: "Filtrar" })
      .click();
    await expect(page.getByRole("menu", { name: "Filtrar por" })).toContainText(
      "Só com conexão"
    );
    await waitForAnimationsToEnd(page);
    expect(await axeFaults(page)).toEqual([]);
  });
});

test.describe("Estoque, data do movimento", () => {
  // With the browser zone pinned to UTC only the store's zone can give the day before the turn; in São Paulo both agree.
  test.use({ timezoneId: "UTC" });

  test("perto da meia-noite de São Paulo o botão da data mostra o dia da loja, não o dia em UTC", async ({
    page,
  }) => {
    await stockStates.receiveNearMidnight(page);
    await expect(
      page.getByRole("button", { name: DATE_BUTTON })
    ).toHaveAttribute("aria-label", `Data, ${NEAR_MIDNIGHT_STORE_DAY.button}`);
  });

  test("perto da meia-noite de São Paulo o recebimento enviado leva o dia da loja em occurredOn", async ({
    page,
  }) => {
    const sent: { occurredOn?: string }[] = [];
    await page.route("**/rpc/inventory/receiveStock", (route) => {
      sent.push(JSON.parse(route.request().postData() ?? "{}").json);
      return route.abort("failed");
    });
    await stockStates.receiveNearMidnight(page);
    await page.getByRole("button", { exact: true, name: "Revisar" }).click();
    await page.getByRole("button", { name: CONFIRM_BUTTON }).click();
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    expect(sent[0]?.occurredOn).toBe(NEAR_MIDNIGHT_STORE_DAY.sent);
  });
});

test.describe("Pendências, Precisa de ação", () => {
  test("a faixa abre a tela com os registros recusados e os que esperam", async ({
    page,
  }) => {
    await attentionStates.items(page);
    await expect(strip(page)).toContainText(
      "Precisa de ação4 registros recusados · 2 na fila atrás deles"
    );
    // the subtitle of the page also says "o Polaris recusou"; the cards are the list, and only the refusal of the access says it there, by design: no card repeats a raw server message
    await expect(
      page.getByRole("list").getByText("O Polaris recusou")
    ).toHaveCount(1);
    expect(await axeFaults(page)).toEqual([]);
  });

  test("a 1280 px o título e o texto da faixa ficam na mesma linha de base", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await attentionStates.items(page);
    const letters = (selector: string) =>
      page.locator(selector).evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().bottom;
      });
    const title = '[data-slot="action-strip"] > span:first-child > span';
    const text = '[data-slot="action-strip"] > span:last-child';
    await expect
      .poll(async () =>
        Math.abs((await letters(title)) - (await letters(text)))
      )
      .toBeLessThanOrEqual(1);
  });

  test("o erro da tentativa fica abaixo da confirmação e abaixo das ações, para o botão não descer", async ({
    page,
  }) => {
    await attentionStates.discarding(page);
    const card = page.getByRole("listitem").first();
    const failure = card.getByRole("alert");
    await expect(failure).toContainText("Não foi possível reenviar");
    const top = async (locator: typeof failure) =>
      (await locator.boundingBox())?.y ?? Number.NaN;
    const confirmation = card.getByRole("group", {
      name: DISCARD_CONFIRMATION,
    });
    expect(await top(failure)).toBeGreaterThan(await top(confirmation));

    await card.getByRole("button", { name: "Manter registro" }).click();
    const resubmit = card.getByRole("button", { name: "Reenviar venda" });
    await expect(resubmit).toBeVisible();
    expect(await top(failure)).toBeGreaterThan(await top(resubmit));
  });

  test("sem pendências não há faixa", async ({ page }) => {
    await attentionStates.empty(page);
    await expect(strip(page)).toHaveCount(0);
    expect(await axeFaults(page)).toEqual([]);
  });
});

const FRAME = "[data-list-block]";

test.describe("Estoque, a lista na moldura", () => {
  test("o título e a contagem estão na moldura, a lista é nomeada por ele e a busca e o filtro ficam 16 px acima dela", async ({
    page,
  }) => {
    await stockStates.list(page);
    const frame = page.getByRole("region", { name: "Saldos em estoque" });
    await expect(
      frame.getByRole("heading", { level: 2, name: "Saldos em estoque" })
    ).toBeVisible();
    await expect(frame.locator("[data-list-count]")).toHaveText(
      "4 itens · há mais"
    );
    await expect(
      frame.getByRole("list", { name: "Saldos em estoque" })
    ).toBeVisible();
    await expect(page.locator("[data-list-count]")).toHaveCount(1);
    await expect(frame.getByRole("search")).toHaveCount(0);
    await expect(frame.getByLabel("Buscar no estoque")).toHaveCount(0);

    const geometry = await page.evaluate((selector) => {
      const box = (element: Element | null) => {
        if (element === null) {
          throw new Error("a part of the list is not on the screen");
        }
        const { bottom, left, right, top } = element.getBoundingClientRect();
        return { bottom, left, right, top };
      };
      const frameElement = document.querySelector(selector);
      return {
        bar: box(document.querySelector("search")),
        frame: box(frameElement),
        panel: box(
          frameElement?.querySelector("[data-list-block-scroll]") ?? null
        ),
        rows: [
          ...(frameElement?.querySelectorAll("[data-list-block-row]") ?? []),
        ].map(box),
      };
    }, FRAME);
    expect(geometry.frame.top - geometry.bar.bottom).toBeCloseTo(16, 0);
    expect(geometry.rows).toHaveLength(4);
    for (const row of geometry.rows) {
      expect(row.left).toBeCloseTo(geometry.panel.left, 0);
      expect(row.right).toBeCloseTo(geometry.panel.right, 0);
    }
  });

  test("sem nenhuma variante: só o estado vazio, sem moldura, sem busca nem filtro", async ({
    page,
  }) => {
    await stockStates.empty(page);
    await expect(page.locator(FRAME)).toHaveCount(0);
    const empty = page.getByRole("status").filter({
      hasText: "Nenhum item cadastrado.",
    });
    await expect(empty).toContainText(
      "Cadastre um produto para controlar o estoque dele."
    );
    await expect(
      empty.getByRole("link", { name: "Ir para Produtos" })
    ).toBeVisible();
    await expect(page.getByLabel("Buscar no estoque")).toBeHidden();
    await expect(bar(page)).toBeHidden();
  });

  test("busca sem resultado: a moldura fica, com a contagem e a frase no painel", async ({
    page,
  }) => {
    await stockStates.noResult(page);
    const frame = page.getByRole("region", { name: "Saldos em estoque" });
    await expect(frame).toHaveAttribute("data-state", "filtered-empty");
    await expect(frame.locator("[data-list-count]")).toHaveText("0 itens");
    await expect(frame.getByText("Nenhum item com “zzz”.")).toBeVisible();
    await expect(frame.getByRole("list")).toHaveCount(0);
  });

  test("a contagem é o mesmo nó entre a lista e a busca sem resultado, para o leitor de tela ouvir a mudança", async ({
    page,
  }) => {
    await stockStates.noResult(page);
    const count = page.locator("[data-list-count]");
    await expect(count).toHaveText("0 itens");
    await expect(count).toHaveAttribute("aria-live", "polite");
    await count.evaluate((node) => {
      node.setAttribute("data-kept", "");
    });

    await page.getByLabel("Buscar no estoque").fill("");
    await expect(page.locator(`${FRAME} [data-list-block-row]`)).toHaveCount(4);
    await expect(count).toHaveText("4 itens");
    await expect(count).toHaveAttribute("data-kept", "");

    await page.getByLabel("Buscar no estoque").fill("zzz");
    await expect(page.locator(FRAME)).toHaveAttribute(
      "data-state",
      "filtered-empty"
    );
    await expect(count).toHaveText("0 itens");
    await expect(page.locator("[data-list-count][data-kept]")).toHaveCount(1);
  });

  test("erro ao ler: sem moldura, o aviso com Tentar novamente", async ({
    page,
  }) => {
    await stockStates.error(page);
    await expect(page.locator(FRAME)).toHaveCount(0);
    await expect(
      page.getByRole("alert").getByRole("button", { name: "Tentar novamente" })
    ).toBeVisible();
  });

  test("sem internet: o aviso fica acima da busca e do filtro, e a moldura segue com a lista do aparelho", async ({
    page,
  }) => {
    await stockStates.offline(page);
    const notice = await page
      .locator('[data-slot="alert"]')
      .filter({ hasText: "Sem conexão." })
      .boundingBox();
    const controls = await bar(page).boundingBox();
    expect(notice).not.toBeNull();
    expect(controls).not.toBeNull();
    expect((notice?.y ?? 0) + (notice?.height ?? 0)).toBeLessThanOrEqual(
      controls?.y ?? 0
    );
    await expect(page.locator(FRAME)).toHaveCount(1);
  });
});
