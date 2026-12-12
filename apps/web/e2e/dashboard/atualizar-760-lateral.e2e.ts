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

const SHRINK_ZERO = /shrink-0/;

const rpcPrefix = /^\/rpc\//;

interface Placement {
  actionsLeft: number;
  clientWidth: number;
  controls: number;
  controlsRight: number;
  panelRight: number;
  scrollWidth: number;
  titleRight: number;
}

async function answer(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    body: JSON.stringify(body),
    contentType: "application/json",
    headers: { ...WORKER_MARK },
    status,
  });
}

async function openResult(page: Page, width: number, search = "") {
  const onMetas = search.includes("aba=metas");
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
  await page.goto(`/dashboard${search}`);
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Resultado" })
  ).toBeVisible();
  if (!onMetas) {
    await expect(updatedLine(page)).toBeVisible();
    await expect(periodButton(page)).toBeVisible();
    await expect(refreshButton(page)).toBeVisible();
  }
}

async function place(page: Page): Promise<Placement> {
  return await page.evaluate(() => {
    const actions = document.querySelector("[data-title-actions]");
    const panel = document.querySelector('[data-slot="sidebar-inset"]');
    const rights = (root: Element | null, selector: string) =>
      root
        ? [...root.querySelectorAll(selector)].map(
            (element) => element.getBoundingClientRect().right
          )
        : [];
    const controls = rights(actions, "button");
    const title = document.querySelector("[data-title-line] > :first-child");
    return {
      actionsLeft: actions?.getBoundingClientRect().left ?? 0,
      clientWidth: document.documentElement.clientWidth,
      controls: controls.length,
      controlsRight: Math.max(...controls),
      panelRight: panel?.getBoundingClientRect().right ?? 0,
      scrollWidth: document.documentElement.scrollWidth,
      titleRight: Math.max(...rights(title, "h1, button")),
    };
  });
}

/** From 760 px the actions are beside the title; under it on a phone, where they are not to the right of it. */
async function expectInsidePanel(page: Page, beside: boolean) {
  const placement = await place(page);
  expect(placement.controls).toBeGreaterThanOrEqual(2);
  if (beside) {
    expect(placement.titleRight).toBeLessThanOrEqual(placement.actionsLeft);
  }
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
    await expectInsidePanel(page, true);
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
    await expectInsidePanel(page, width >= 760);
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

test("a 760 px, com um período de um ano a outro, o título não encosta nas ações e nada passa da borda", async ({
  page,
}) => {
  await openResult(page, 760, "?de=2025-10-15&ate=2026-10-14");
  await expect(periodButton(page)).toContainText("2025");
  await expectInsidePanel(page, true);
});

test("na aba Metas, a 760 px, a caixa de ações segue encolhendo com a linha", async ({
  page,
}) => {
  await openResult(page, 760, "?aba=metas");
  await expect(page.locator("[data-title-actions]")).not.toHaveClass(
    SHRINK_ZERO
  );
});
