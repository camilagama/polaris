/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { FakeReportServer, installServer, signIn } from "./dashboard/shared";
import { WORKER_MARK } from "./worker-mark";

/**
 * Opening the "Mais ações" menu of one goal card while the menu of another is still leaving (the exit animation
 * lasts 100 ms) must not leave a Base UI `data-base-ui-inert` layer on the page: the next click outside the menus
 * ("Atualizar metas") has to reach its button at once. The goals come from a stand-in for `goal.list`; the screen is
 * the real one, in the lab.
 */
const NOW = "2026-10-14T12:00:00.000Z";
const ROUNDS = 20;
/** Animation frames between Esc and the press on the second menu: 0 to 6 frames span the 100 ms of the exit. */
const MAX_FRAMES = 6;
const SECOND_LABEL = "Mais ações para Meta de vendas";
const INERT = "[data-base-ui-inert]";
const CLICK_TIMEOUT = 5000;
const TEST_TIMEOUT = 90_000;

const goalOf = (n: number, name: string) => ({
  achievedValue: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  endsOn: "2026-10-31",
  id: `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`,
  kind: "net_sales",
  name,
  organizationId: "0199c2d0-0000-7000-8000-00000000ffff",
  paused: false,
  progress: {
    percent: "32.1",
    periodEnded: false,
    reached: false,
    value: "450.00",
  },
  settledAt: null,
  startsOn: "2026-10-01",
  status: "active",
  target: "1400.00",
  updatedAt: "2026-10-01T12:00:00.000Z",
  version: 1,
});

const GOALS = [goalOf(1, "Meta de outubro"), goalOf(2, "Meta de vendas")];

/** Answers `goal.list` with two active goals and counts the reads; the report procedures stay with the shared stand-in. */
async function installGoals(page: Page) {
  const reads = { count: 0 };
  await page.route("**/rpc/goal/list", async (route: Route) => {
    reads.count += 1;
    await route.fulfill({
      body: JSON.stringify({ json: { goals: GOALS }, meta: [] }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
      status: 200,
    });
  });
  return reads;
}

/** Waits `frames` rendered frames in the page: the delay is the browser's own clock, not a sleep of the test. */
async function afterFrames(page: Page, frames: number) {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;
        const tick = () => {
          if (left <= 0) {
            resolve();
            return;
          }
          left -= 1;
          requestAnimationFrame(tick);
        };
        tick();
      }),
    frames
  );
}

/** Records, at each press on the second card's button, whether a menu was still leaving: the proof that the race happened. */
async function watchOverlaps(page: Page) {
  await page.evaluate((label) => {
    const seen: boolean[] = [];
    (window as unknown as { menuOverlaps: boolean[] }).menuOverlaps = seen;
    document.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target as Element | null;
        if (target?.closest(`button[aria-label="${label}"]`)) {
          seen.push(
            document.querySelector('[role="menu"][data-closed]') !== null
          );
        }
      },
      true
    );
  }, SECOND_LABEL);
}

test("abrir o menu de outro cartão durante a saída do primeiro não deixa camada inerte", async ({
  page,
}) => {
  test.setTimeout(TEST_TIMEOUT);
  const server = new FakeReportServer();
  await page.clock.setFixedTime(new Date(NOW));
  await installServer(page, server);
  const reads = await installGoals(page);
  await signIn(page, `user-${crypto.randomUUID()}`);

  await page.getByRole("tab", { name: "Metas" }).click();
  const first = page.getByRole("button", {
    name: "Mais ações para Meta de outubro",
  });
  const second = page.getByRole("button", { name: SECOND_LABEL });
  const firstMenu = page.getByRole("menu", {
    name: "Mais ações para Meta de outubro",
  });
  const secondMenu = page.getByRole("menu", { name: SECOND_LABEL });
  const refresh = page.getByRole("button", { name: "Atualizar metas" });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await watchOverlaps(page);

  for (let round = 0; round < ROUNDS; round += 1) {
    const frames = round % (MAX_FRAMES + 1);
    const where = `rodada ${round + 1}, ${frames} quadro(s) depois do Esc`;

    // biome-ignore lint/performance/noAwaitInLoops: each round starts from the page the one before left
    await first.click();
    await expect(firstMenu, where).toBeVisible();
    const box = await second.boundingBox();
    if (!box) {
      throw new Error("o botão do segundo cartão não mediu");
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press("Escape");
    await afterFrames(page, frames);
    await page.mouse.down();
    await page.mouse.up();
    await expect(secondMenu, where).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu"), where).toHaveCount(0);
    await expect(page.locator(INERT), where).toHaveCount(0, {
      timeout: CLICK_TIMEOUT,
    });

    const before = reads.count;
    await refresh.click({ timeout: CLICK_TIMEOUT });
    await expect
      .poll(() => reads.count, { message: where })
      .toBeGreaterThan(before);
    await expect(page.locator(INERT), where).toHaveCount(0);
  }
  const overlaps = await page.evaluate(
    () =>
      (window as unknown as { menuOverlaps: boolean[] }).menuOverlaps.filter(
        Boolean
      ).length
  );
  expect(
    overlaps,
    "rodadas em que o segundo menu abriu com o primeiro ainda saindo"
  ).toBeGreaterThan(0);
});
