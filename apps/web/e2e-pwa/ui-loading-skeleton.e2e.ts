import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { historyStates } from "./ui-history-states";
import { saleDetailStates } from "./ui-sale-detail-states";
import { stockStates } from "./ui-stock-states";

/**
 * The loading of the sale detail: a `role="status"` card that carries the sentence for the screen reader
 * and, as the picture, the skeleton (hidden from the screen reader). The loading of the stock and of the sales
 * history is the one of the `ListBlock`: the frame and its title stay, the sentence is in a status of the frame
 * and the rows are skeleton out of the screen reader's way. The states are the ones the guardrails open
 * (`ui-*-states.ts`), the read never answers.
 */
const SCREEN_READER_ONLY = /sr-only/;
const SLOW_READ = "Demorando mais que o normal…";
const EMPTY_OR_SLOW = /^(Demorando mais que o normal…)?$/;
const SLOW_READ_WAIT = { timeout: 10_000 };
const LOADING: ReadonlyArray<{
  message: string;
  name: string;
  open: (page: Page) => Promise<void>;
}> = [
  {
    message: "Carregando venda…",
    name: "Detalhe da venda",
    open: saleDetailStates.loading,
  },
];

for (const screen of LOADING) {
  test(`${screen.name}: carregando é um status com a frase para o leitor de tela e o esqueleto escondido dele`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.includes("mobile"), "a mesma tela");
    await screen.open(page);

    const status = page.getByRole("status").filter({ hasText: screen.message });
    await expect(status).toHaveCount(1);
    await expect(status).toHaveAttribute("aria-busy", "true");
    // the sentence is read, not drawn
    await expect(status.locator("p.sr-only")).toHaveText(screen.message);
    // the picture: skeletons, every one of them out of the screen reader's way
    const drawn = status.locator('[data-slot="skeleton"]');
    await expect(drawn).not.toHaveCount(0);
    await expect(
      status.locator('[aria-hidden="true"] [data-slot="skeleton"]')
    ).toHaveCount(await drawn.count());
    // the only text drawn is the line that waits for a slow read: empty at first, "Demorando mais que o normal…" after 3 s
    const slowLine = status.locator('[data-slot="slow-read-line"]');
    await expect(slowLine).toHaveCount(1);
    const lastBar = (await drawn.last().boundingBox()) ?? null;
    const lineBox = (await slowLine.boundingBox()) ?? null;
    expect(lastBar).not.toBeNull();
    expect(lineBox).not.toBeNull();
    expect(
      (lineBox?.y ?? 0) - ((lastBar?.y ?? 0) + (lastBar?.height ?? 0))
    ).toBeCloseTo(6, 0);
    const heightBefore = (await status.boundingBox())?.height ?? 0;
    await expect(slowLine).toHaveText("Demorando mais que o normal…", {
      timeout: 15_000,
    });
    await expect(status).toHaveText(
      `${screen.message}Demorando mais que o normal…`
    );
    const heightAfter = (await status.boundingBox())?.height ?? 0;
    expect(heightBefore).toBeGreaterThan(0);
    expect(Math.abs(heightAfter - heightBefore)).toBeLessThanOrEqual(1);
  });
}

test("Estoque: carregando mantém a moldura e o título, diz Carregando… só ao leitor de tela e esconde o esqueleto dele", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "a mesma tela");
  await stockStates.loading(page);

  const frame = page.getByRole("region", { name: "Saldos em estoque" });
  await expect(frame).toHaveAttribute("data-state", "loading");
  await expect(
    frame.getByRole("heading", { name: "Saldos em estoque" })
  ).toBeVisible();
  await expect(frame.getByRole("status")).toHaveText("Carregando…");
  await expect(frame.getByRole("status")).toHaveClass(SCREEN_READER_ONLY);
  const drawn = frame.locator('[data-slot="skeleton"]');
  await expect(drawn).not.toHaveCount(0);
  await expect(
    frame.locator('[aria-hidden="true"] [data-slot="skeleton"]')
  ).toHaveCount(await drawn.count());
  await expect(frame.locator("[data-list-count]")).toHaveText(EMPTY_OR_SLOW);
});

test("Estoque: carregando a 1280 px diz a frase de espera na vaga do total depois de 3 s, e a linha do corpo não existe para a tela", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "a mesma tela");
  await page.setViewportSize({ height: 800, width: 1280 });
  await stockStates.loading(page);

  const frame = page.getByRole("region", { name: "Saldos em estoque" });
  await expect(frame.locator("[data-list-count]")).toHaveText(
    SLOW_READ,
    SLOW_READ_WAIT
  );
  await expect(frame.locator("[data-list-count] span")).toBeVisible();
  await expect(frame.locator("[data-list-slow-read]")).toBeHidden();
  await expect(
    frame.getByText(SLOW_READ).filter({ visible: true })
  ).toHaveCount(1);
});

test("Estoque: carregando a 360 px deixa a vaga do total vazia e diz a frase na linha reservada do corpo depois de 3 s", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "a mesma tela");
  await page.setViewportSize({ height: 740, width: 360 });
  await stockStates.loading(page);

  const frame = page.getByRole("region", { name: "Saldos em estoque" });
  const line = frame.locator("[data-list-slow-read]");
  await expect(line).toBeVisible();
  const heightBefore = (await line.boundingBox())?.height;
  await expect(line).toHaveText(SLOW_READ, SLOW_READ_WAIT);
  expect((await line.boundingBox())?.height).toBe(heightBefore);
  await expect(frame.locator("[data-list-count] span")).toBeHidden();
  await expect(
    frame.getByText(SLOW_READ).filter({ visible: true })
  ).toHaveCount(1);
});

test("Histórico de vendas: carregando é a moldura com o título, a frase só para o leitor de tela e o esqueleto escondido dele", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "a mesma tela");
  await historyStates.loading(page);

  const block = page.locator("[data-list-block]");
  await expect(block.getByRole("heading", { name: "Vendas" })).toBeVisible();
  const status = block.getByRole("status").filter({ hasText: "Carregando…" });
  await expect(status).toHaveCount(1);
  await expect(status).toHaveClass(SCREEN_READER_ONLY);
  await expect(status).toHaveText("Carregando…");
  const drawn = block.locator(
    '[data-list-block-scroll] [data-slot="skeleton"]'
  );
  await expect(drawn).not.toHaveCount(0);
  expect(
    await drawn.evaluateAll((skeletons) =>
      skeletons.every(
        (skeleton) => skeleton.closest('[aria-hidden="true"]') !== null
      )
    )
  ).toBe(true);
});
