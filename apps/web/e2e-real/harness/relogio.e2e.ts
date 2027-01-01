import { expect, openJourney, testNow, test } from "../fixtures";

/** The page clock starts at the instant of the attempt and RUNS: timers fire as in the product (no pauseAt). */
test("o relógio parte do instante da tentativa e corre: um setTimeout de 100 ms dispara", async ({
  browser,
}, testInfo) => {
  const { page } = await openJourney(browser, testInfo, "relogio", {
    organization: false,
  });
  // the fixture counts only finished /rpc/ requests, and the assertions below can end before the first one does
  const firstRpc = page.waitForEvent("requestfinished", (request) =>
    new URL(request.url()).pathname.startsWith("/rpc/")
  );
  await page.goto("/offline-poc"); // any page of the app; no data needed
  const fired = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(true), 100);
        setTimeout(() => resolve(false), 5000);
      })
  );
  expect(fired).toBe(true);
  const [first, second] = await page.evaluate(async () => {
    const before = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return [before, Date.now()];
  });
  expect(first).toBeGreaterThanOrEqual(testNow());
  expect(first).toBeLessThan(testNow() + 30 * 60_000);
  expect((second as number) - (first as number)).toBeGreaterThanOrEqual(200);
  await firstRpc;
});
