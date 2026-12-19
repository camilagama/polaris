/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  FakeReportServer,
  goalsRegion,
  METAS_TAB,
  openDashboard,
} from "./shared";

const DAY = 86_400_000;
/** The clock of the page and of the stand-in server: 13 days into a period of 26, so the pace is half the target. */
const NOW = new Date(Date.UTC(2026, 9, 14, 12));
const PAST_DAYS = 13;
const LEFT_DAYS = 13;
const isoAt = (days: number) =>
  new Date(NOW.getTime() + days * DAY).toISOString();
const dayAt = (days: number) => isoAt(days).slice(0, 10);
const BEHIND_MONEY = /^Atrasada · deveria estar em R\$ 1\.750,00\u00a0hoje$/;
const BEHIND_MONEY_360 = /^Atrasada · deveria estar em R\$ 840,00\u00a0hoje$/;
const BEHIND_COUNT = /^Atrasada · deveria estar em 30 vendas\u00a0hoje$/;
const NARROW_WIDTH = 320;
const PHONE_WIDTH = 360;

interface SeededGoal {
  kind: "net_sales" | "sale_count";
  name: string;
  progress: { percent: string; value: string };
  target: string;
}

const goalWire = (goal: SeededGoal, index: number) => ({
  achievedValue: null,
  createdAt: isoAt(-PAST_DAYS),
  endsOn: dayAt(LEFT_DAYS - 1),
  id: `0199c2d0-0000-7000-8000-${(index + 1).toString(16).padStart(12, "0")}`,
  kind: goal.kind,
  name: goal.name,
  organizationId: "0199c2d0-0000-7000-8000-00000000ffff",
  paused: false,
  progress: {
    percent: goal.progress.percent,
    periodEnded: false,
    reached: false,
    value: goal.progress.value,
  },
  settledAt: null,
  startsOn: dayAt(-PAST_DAYS),
  status: "active",
  target: goal.target,
  updatedAt: isoAt(-PAST_DAYS),
  version: 1,
});

class GoalsServer extends FakeReportServer {
  readonly goals: readonly SeededGoal[];

  constructor(goals: readonly SeededGoal[]) {
    super();
    this.goals = goals;
    this.now = NOW.toISOString();
  }

  override async handle(
    procedure: string,
    input: Record<string, unknown>
  ): ReturnType<FakeReportServer["handle"]> {
    if (procedure === "goal/list") {
      const goals: unknown = this.goals.map(goalWire);
      return {
        body: { json: { goals }, meta: [] },
        status: 200,
      } as Awaited<ReturnType<FakeReportServer["handle"]>>;
    }
    return await super.handle(procedure, input);
  }
}

/** 13 days past of 26: the expected value is half the target, R$ 1.750,00, with R$ 600,00 reached. */
const LATE_MONEY: SeededGoal = {
  kind: "net_sales",
  name: "Vendas de outubro",
  progress: { percent: "17.1", value: "600.00" },
  target: "3500.00",
};

/** Half of R$ 1.680,00 is R$ 840,00. */
const LATE_MONEY_SMALL: SeededGoal = {
  kind: "net_sales",
  name: "Vendas de outubro",
  progress: { percent: "10.0", value: "168.00" },
  target: "1680.00",
};

/** Half of 60 sales is 30 sales. */
const LATE_COUNT: SeededGoal = {
  kind: "sale_count",
  name: "Vendas de outubro",
  progress: { percent: "11.7", value: "7" },
  target: "60",
};

async function openGoals(
  page: Page,
  goal: SeededGoal,
  width: number
): Promise<Locator> {
  await page.setViewportSize({ height: 740, width });
  await page.clock.setFixedTime(NOW);
  await openDashboard(page, new GoalsServer([goal]));
  await page.getByRole("tab", { name: METAS_TAB }).click();
  await expect(goalsRegion(page)).toBeVisible();
  const pace = goalsRegion(page).locator("[data-pace]");
  await expect(pace).toContainText("Atrasada");
  return pace;
}

/**
 * The words of the line of the pace, each with the line it landed on (the top of its box), measured on the rendered text.
 * A run of non-breaking spaces is one word, as the eye reads it.
 */
function linesOf(pace: Locator): Promise<string[][]> {
  return pace.evaluate((element) => {
    const lines = new Map<number, string[]>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? "";
      for (const match of text.matchAll(/[^ ]+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rects = [...range.getClientRects()];
        const top = Math.round(rects.at(-1)?.top ?? 0);
        const words = lines.get(top) ?? [];
        words.push(match[0]);
        lines.set(top, words);
      }
    }
    return [...lines.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, words]) => words);
  });
}

/** The words of the sentence "deveria estar em …", line by line: the words of the label before it are not in it. */
async function phraseLines(pace: Locator): Promise<string[][]> {
  const lines = await linesOf(pace);
  return lines
    .map((words) => words.filter((word) => word !== "Atrasada" && word !== "·"))
    .filter((words) => words.length > 0);
}

test.describe("o ritmo da meta atrasada a 320 px", () => {
  test("a frase em dinheiro não deixa palavra sozinha numa linha", async ({
    page,
  }) => {
    const pace = await openGoals(page, LATE_MONEY, NARROW_WIDTH);
    await expect(pace).toHaveText(BEHIND_MONEY);
    for (const words of await phraseLines(pace)) {
      expect(words.length, words.join(" ")).toBeGreaterThan(1);
    }
  });

  test("a frase de uma meta de contagem não deixa palavra sozinha numa linha", async ({
    page,
  }) => {
    const pace = await openGoals(page, LATE_COUNT, NARROW_WIDTH);
    await expect(pace).toHaveText(BEHIND_COUNT);
    for (const words of await phraseLines(pace)) {
      expect(words.length, words.join(" ")).toBeGreaterThan(1);
    }
  });
});

test.describe("o ritmo da meta atrasada a 360 px", () => {
  test("o valor de R$ 840,00 fica em uma linha só", async ({ page }) => {
    const pace = await openGoals(page, LATE_MONEY_SMALL, PHONE_WIDTH);
    await expect(pace).toHaveText(BEHIND_MONEY_360);
    const amount = pace.getByText("R$ 840,00", { exact: true });
    await expect(amount).toBeVisible();
    const rects = await amount.evaluate((element) => [
      ...element.getClientRects(),
    ]);
    expect(rects).toHaveLength(1);
  });
});
