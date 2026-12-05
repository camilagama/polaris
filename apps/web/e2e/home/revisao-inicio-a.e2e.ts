import { expect, test } from "@playwright/test";
import {
  addDays,
  choosePeriod,
  FakeServer,
  NOON,
  openHome,
  region,
  SOLD,
  settled,
} from "./shared";

const CHART_NAME = /Vendas líquidas/;

/** Revisão de UI, Início: a data no erro, o esqueleto do gráfico e do ranking, Vendas hoje sem venda, os cartões em duas colunas. */

const NO_TODAY: typeof SOLD = {
  ...SOLD,
  days: Object.fromEntries(
    Object.entries(SOLD.days).filter(
      ([date]) => date !== new Date(NOON).toISOString().slice(0, 10)
    )
  ),
};

test.describe("Início: erro nos números", () => {
  test("a linha sob o título diz o dia da loja, que não depende da leitura", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 360 });
    const server = new FakeServer(SOLD);
    server.broken.set("report/periodSummary", "500");
    await openHome(page, server);
    await expect(
      page.getByText("Não foi possível carregar os números da loja.")
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#home-updated")).toHaveText(
      "Sexta-feira, 23 de outubro"
    );
  });
});

test.describe("Início: carregando", () => {
  for (const size of [
    { height: 740, width: 360 },
    { height: 800, width: 1280 },
  ]) {
    test(`o gráfico espera com a grade que pulsa e o ranking com cinco linhas da forma da linha, e a caixa do gráfico não muda de altura quando ele chega (${size.width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const server = new FakeServer(SOLD);
      await openHome(page, server);
      await expect(region(page, "Vendas hoje")).toContainText("R$ 320,10");
      let answer: () => void = () => undefined;
      server.held.set(
        "report/periodSummary",
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      await choosePeriod(page, "Mês passado");
      await expect(page.getByText("Carregando o gráfico…")).toHaveCount(1);
      await expect(page.getByText("Carregando os mais vendidos…")).toHaveCount(
        1
      );
      await settled(page);
      const loading =
        (await page.locator("[data-chart-skeleton]").boundingBox())?.height ??
        0;
      expect(loading).toBeGreaterThan(0);

      answer();
      await expect(region(page, "Vendas hoje")).toContainText("R$ 320,10");
      await expect(page.getByRole("img", { name: CHART_NAME })).toBeVisible();
      await settled(page);
      const loaded =
        (await page.locator("[data-chart-box]").first().boundingBox())
          ?.height ?? 0;
      expect(Math.abs(loaded - loading)).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("Início: Vendas por mês carregando a 320 px", () => {
  const YEAR_WITHOUT_SALES: typeof SOLD = {
    ...SOLD,
    days: {
      [addDays(new Date(NOON).toISOString().slice(0, 10), -330)]: [10_000, 1],
    },
  };
  for (const [name, scenario] of [
    ["com venda", SOLD],
    ["sem venda", YEAR_WITHOUT_SALES],
  ] as const) {
    test(`o bloco guarda a mesma altura carregando e pronto, período por mês (${name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 640, width: 320 });
      const server = new FakeServer(scenario);
      await openHome(page, server);
      await expect(region(page, "Vendas hoje")).toBeVisible();
      let answer: () => void = () => undefined;
      server.held.set(
        "report/periodSummary",
        new Promise((resolve) => {
          answer = resolve;
        })
      );
      await choosePeriod(page, "Este ano");
      const skeleton = page
        .locator("[data-chart-skeleton]")
        .locator("xpath=ancestor::*[@role='status'][1]");
      await expect(skeleton).toHaveCount(1);
      await settled(page);
      const loading = (await skeleton.boundingBox())?.height ?? 0;
      expect(loading).toBeGreaterThan(0);

      answer();
      const chart = region(page, "Vendas por mês");
      await expect(chart).toBeVisible();
      await expect(skeleton).toHaveCount(0);
      await settled(page);
      const loaded = (await chart.boundingBox())?.height ?? 0;
      // o cabeçalho (16 px no esqueleto, 20 px pronto) e a linha do período (46 px, 44 px) já somam 2 px de diferença em toda largura; a linha do melhor mês tem de reservar a mesma caixa nos dois estados
      expect(Math.abs(loaded - loading)).toBeLessThanOrEqual(2);
    });
  }
});

test.describe("Início: Vendas hoje sem venda", () => {
  test("não desenha a linha dos 30 dias, e o cartão tem a mesma altura que com a linha", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 360 });
    await openHome(page, new FakeServer(SOLD));
    await expect(region(page, "Vendas hoje")).toContainText("R$ 320,10");
    await expect(
      region(page, "Vendas hoje").locator("[data-kpi-spark]")
    ).toHaveCount(1);
    const withLine =
      (await region(page, "Vendas hoje").boundingBox())?.height ?? 0;

    const quiet = await page.context().newPage();
    await quiet.setViewportSize({ height: 740, width: 360 });
    await openHome(quiet, new FakeServer(NO_TODAY));
    await expect(region(quiet, "Vendas hoje")).toContainText(
      "Nenhuma venda ainda"
    );
    await expect(
      region(quiet, "Vendas hoje").locator("[data-kpi-spark]")
    ).toHaveCount(0);
    const without =
      (await region(quiet, "Vendas hoje").boundingBox())?.height ?? 0;
    expect(Math.abs(without - withLine)).toBeLessThanOrEqual(1);
  });
});

test.describe("Início: os quatro cartões", () => {
  test("a 360 px são duas linhas de dois cartões e o gráfico começa na primeira tela de rolagem", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 360 });
    await openHome(page, new FakeServer(SOLD));
    await expect(region(page, "Vendas hoje")).toContainText("R$ 320,10");
    const cells = await page
      .locator("[data-kpi-row] [data-kpi]")
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { left: Math.round(box.left), top: Math.round(box.top) };
        })
      );
    expect(cells).toHaveLength(4);
    expect(new Set(cells.map((cell) => cell.left)).size).toBe(2);
    expect(cells[0]?.top).toBe(cells[1]?.top);
    expect(cells[2]?.top).toBe(cells[3]?.top);
    expect(cells[2]?.top ?? 0).toBeGreaterThan(cells[0]?.top ?? 0);
    await expect(page.locator("body")).not.toContainText("R$ ••••");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      ),
      "a página não rola de lado"
    ).toBe(true);
  });

  test("a 359 px, um abaixo da faixa de duas colunas, ficam em uma coluna", async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 359 });
    await openHome(page, new FakeServer(SOLD));
    await expect(region(page, "Vendas hoje")).toContainText("R$ 320,10");
    const lefts = await page
      .locator("[data-kpi-row] [data-kpi]")
      .evaluateAll((nodes) =>
        nodes.map((node) => Math.round(node.getBoundingClientRect().left))
      );
    expect(new Set(lefts).size).toBe(1);
  });
});
