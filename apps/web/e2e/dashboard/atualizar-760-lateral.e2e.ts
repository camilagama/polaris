/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serve } from "../shell-server";
import { WORKER_MARK } from "../worker-mark";
import {
  FakeReportServer,
  periodButton,
  refreshButton,
  updatedLine,
} from "./shared";

/**
 * The line of the title of the Resultado inside the real shell: with the sidebar open the panel is narrower than the
 * window, so the period and "Atualizar" have to fit the panel and not the window. The time of the read ("Atualizado às
 * 09:00") is on the line, so the read has to be answered: without it the line is shorter and the defect does not show.
 */
const EDGE = 16;

const SIDEBAR_WIDTH = 256;

/** The icon alone is a square of the large control, at most this wide; with the text the button is wider. */
const ICON_ONLY_MAX = 48;

const rpcPrefix = /^\/rpc\//;

interface Placement {
  clientWidth: number;
  controlsRight: number;
  panelRight: number;
  scrollWidth: number;
}

async function answer(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    headers: { ...WORKER_MARK },
    status,
  });
}

async function openResult(page: Page, width: number) {
  const server = new FakeReportServer();
  await page.clock.setFixedTime(new Date(server.now));
  await page.setViewportSize({ height: 800, width });
  await serve(page);
  await page.route("**/rpc/report/**", async (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      rpcPrefix,
      ""
    );
    const body = route.request().postDataJSON() as {
      json?: Record<string, unknown>;
    } | null;
    const reply = await server.handle(procedure, body?.json ?? {});
    await answer(route, reply.body, reply.status);
  });
  await page.route("**/rpc/goal/**", (route) =>
    answer(route, { json: { goals: [] }, meta: [] })
  );
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Resultado" })
  ).toBeVisible();
  await expect(updatedLine(page)).toBeVisible();
  await expect(periodButton(page)).toBeVisible();
  await expect(refreshButton(page)).toBeVisible();
}

async function place(page: Page): Promise<Placement> {
  return await page.evaluate(() => {
    const actions = document.querySelector("[data-title-actions]");
    const panel = document.querySelector('[data-slot="sidebar-inset"]');
    const controls = actions
      ? [...actions.querySelectorAll("button")].map(
          (control) => control.getBoundingClientRect().right
        )
      : [];
    return {
      clientWidth: document.documentElement.clientWidth,
      controlsRight: Math.max(...controls),
      panelRight: panel?.getBoundingClientRect().right ?? 0,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
}

async function expectInsidePanel(page: Page) {
  const placement = await place(page);
  expect(placement.controlsRight).toBeLessThanOrEqual(
    placement.panelRight - EDGE
  );
  expect(placement.scrollWidth).toBe(placement.clientWidth);
}

for (const width of [760, 780]) {
  test(`a ${width} px, com a lateral aberta, o período e "Atualizar" não passam da borda do painel e a página não rola de lado`, async ({
    page,
  }) => {
    await openResult(page, width);
    const sidebar = page.locator('[data-slot="sidebar"]');
    await expect(sidebar).toHaveAttribute("data-state", "expanded");
    expect((await sidebar.boundingBox())?.width).toBeGreaterThanOrEqual(
      SIDEBAR_WIDTH
    );
    await expectInsidePanel(page);
    expect(
      (await refreshButton(page).boundingBox())?.width ?? 0
    ).toBeGreaterThan(ICON_ONLY_MAX);
  });
}

for (const width of [320, 360, 800, 1024, 1280]) {
  test(`a ${width} px, a linha do título tem o período e "Atualizar" dentro do painel, sem rolagem de lado`, async ({
    page,
  }) => {
    await openResult(page, width);
    await expectInsidePanel(page);
    const box = await refreshButton(page).boundingBox();
    expect((box?.width ?? 0) > ICON_ONLY_MAX).toBe(width >= 760);
  });
}

test("a ordem do foco na linha do título segue título, período, Atualizar", async ({
  page,
}) => {
  await openResult(page, 760);
  const order = await page.evaluate(() => {
    const line = document.querySelector("[data-title-line]");
    const controls = line
      ? [...line.querySelectorAll("button")].map(
          (control) => control.getAttribute("aria-label") ?? control.innerText
        )
      : [];
    return controls.map((name) => name.trim());
  });
  const period = order.findIndex((name) => name.startsWith("Período"));
  const refresh = order.indexOf("Atualizar");
  expect(period).toBeGreaterThanOrEqual(0);
  expect(refresh).toBe(period + 1);
});
