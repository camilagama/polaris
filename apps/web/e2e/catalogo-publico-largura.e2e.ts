/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serve } from "./shell-server";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * "Catálogo público" goes to two columns only where the profile column holds the form: the shell takes 16 rem for its
 * sidebar and the right column keeps 18 rem, so below 56 rem the "Nome público" field would be narrower than 240 px
 * and the label of "Descrição" would run past its box. Up to 56 rem the three blocks stack in the order they are read.
 * From 760 px the screen is measured as the tab of Configurações inside the real shell, so its sidebar and the margins
 * of its content panel count; below that it is measured in the lab, where there is no sidebar.
 */
const HEIGHT = 800;
const CUT_PIXELS = 56 * 16;
const FIELD_MIN_PIXELS = 240;
const ONE_PIXEL = 1;
const SLACK = 0.5;
const PHONE = 360;
const SHELL_FROM = 760;
const THREE_ARRANGEMENT = 1280;

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function stubCatalog(page: Page) {
  await page.route("**/rpc/publicCatalog/setup", (route) =>
    route.fulfill(
      rpc({
        enabled: true,
        profile: null,
        publicOrigin: "https://catalogo.example",
        publishedProductIds: [],
      })
    )
  );
  await page.route("**/rpc/product/list", (route) =>
    route.fulfill(rpc({ products: [] }))
  );
}

async function openCatalog(page: Page, width: number) {
  await page.setViewportSize({ height: HEIGHT, width });
  if (width >= SHELL_FROM) {
    await serve(page);
    await stubCatalog(page);
    await page.goto("/configuracoes?aba=catalogo-publico");
    await expect(page.getByLabel("Nome público")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("heading", { name: "Produtos" })).toBeVisible();
    return;
  }
  await stubCatalog(page);
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=public-catalog");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByLabel("Nome público")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole("heading", { name: "Produtos" })).toBeVisible();
}

interface Measure {
  blockLefts: number[];
  blockWidths: number[];
  fieldWidth: number;
  labelOverflow: string[];
  scrollsSideways: boolean;
}

function measure(page: Page) {
  return page.evaluate((): Measure => {
    const names = ["Perfil público", "Catálogo", "Produtos"];
    const blocks = names.map((name) => {
      const heading = [...document.querySelectorAll("h2")].find(
        (candidate) => candidate.textContent?.trim() === name
      );
      const block = heading?.closest("section, [role=region], fieldset");
      if (!block) {
        throw new Error(`the block "${name}" is not on the screen`);
      }
      return block.getBoundingClientRect();
    });
    const field = document.querySelector<HTMLInputElement>("#public-name");
    if (field === null) {
      throw new Error("the field Nome público is not on the screen");
    }
    const overflow: string[] = [];
    for (const label of document.querySelectorAll("label")) {
      const { control } = label;
      if (control === null || !control.id.startsWith("public-")) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(label);
      const right = Math.max(
        ...[...range.getClientRects()].map((rect) => rect.right)
      );
      if (right > control.getBoundingClientRect().right + 0.5) {
        overflow.push(label.textContent?.trim() ?? "");
      }
    }
    return {
      blockLefts: blocks.map((box) => box.left),
      blockWidths: blocks.map((box) => box.width),
      fieldWidth: field.getBoundingClientRect().width,
      labelOverflow: overflow,
      scrollsSideways:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    };
  });
}

for (const width of [SHELL_FROM, CUT_PIXELS - ONE_PIXEL]) {
  test(`a ${width} px o catálogo fica numa coluna, com o campo "Nome público" na largura do bloco e nenhum rótulo fora da caixa`, async ({
    page,
  }) => {
    await openCatalog(page, width);
    const result = await measure(page);
    const [profile, catalog, products] = result.blockWidths;
    expect(result.blockLefts[0]).toBeCloseTo(result.blockLefts[1] ?? 0, 0);
    expect(result.blockLefts[1]).toBeCloseTo(result.blockLefts[2] ?? 0, 0);
    expect(catalog).toBeCloseTo(profile ?? 0, 0);
    expect(products).toBeCloseTo(profile ?? 0, 0);
    expect(result.fieldWidth).toBeGreaterThanOrEqual(FIELD_MIN_PIXELS);
    expect(result.fieldWidth).toBeLessThanOrEqual((profile ?? 0) + SLACK);
    expect(result.labelOverflow).toEqual([]);
    expect(result.scrollsSideways).toBe(false);
  });
}

test('a 896 px (56 rem) o catálogo vai a duas colunas e o campo "Nome público" tem 240 px ou mais', async ({
  page,
}) => {
  await openCatalog(page, CUT_PIXELS);
  const result = await measure(page);
  const [profile, catalog, products] = result.blockWidths;
  expect(result.blockLefts[1]).toBeGreaterThan(
    (result.blockLefts[0] ?? 0) + (profile ?? 0) - SLACK
  );
  expect(products).toBeGreaterThan((catalog ?? 0) + (profile ?? 0) - SLACK);
  expect(result.fieldWidth).toBeGreaterThanOrEqual(FIELD_MIN_PIXELS);
  expect(result.labelOverflow).toEqual([]);
  expect(result.scrollsSideways).toBe(false);
});

for (const width of [PHONE, THREE_ARRANGEMENT]) {
  test(`a ${width} px a página não rola para os lados e nenhum rótulo passa da caixa`, async ({
    page,
  }) => {
    await openCatalog(page, width);
    const result = await measure(page);
    expect(result.scrollsSideways).toBe(false);
    expect(result.labelOverflow).toEqual([]);
    expect(result.fieldWidth).toBeGreaterThanOrEqual(FIELD_MIN_PIXELS);
  });
}
