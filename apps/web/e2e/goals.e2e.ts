/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { axeFaults, emptyIconFaults } from "../e2e-pwa/ui-guardrails/measures";
import {
  datePickerButton,
  expectNoTypedDates,
  FORM_VIEWPORTS,
  openDatePicker,
  panelHeight,
  pickPeriod,
  touchDay,
} from "./date-pickers";
import {
  expectFormDialogLayout,
  expectKeyboardKeepsMainButton,
  FORM_WIDTHS,
  sizeFor,
} from "./form-dialog-checks";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
} from "./reflow";
import { expectGeist } from "./mono-face";
import { expectSamePlaces, placesOf } from "./same-place";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

const EDIT_BUTTON = /^Editar meta/;
const PHRASE = /Meta batida|Faltou/;

/**
 * The goals panel of the result screen in a real browser, over a small
 * in-memory stand-in for the server's `goal.*` procedures (and a fixed
 * `report.periodSummary`), answered on the RPC wire format. Like the real
 * server, listing settles the goals: one whose progress reached the target
 * becomes completed and stays so, one whose period ended unmet is missed. What
 * the real server computes is proved on PostgreSQL by the goals gate.
 */
const NOW = "2026-10-14T12:00:00.000Z";
const TODAY = "2026-10-14";
const ANY_NAME = /.+/;
const HALF_RANGE_NOTE = /Início \d\d\/\d\d\. Escolha o último dia\./;
/** An amount written on the screen: "R$ 450,00". */
const AN_AMOUNT = /R\$ \d/;
const rpcPrefix = /^\/rpc\//;
const goalActionName = /^((Editar|Cancelar) meta|Mais ações para)/;
const fortyFivePercent = /45,0%/;
const LAB_ADDRESS = /\/offline-screens-lab\?/;
const GOALS_READ_FAILED =
  /^Não foi possível carregar as metas\.\s*Tentar novamente$/;
const GOALS_UNAVAILABLE =
  /^As metas estão temporariamente indisponíveis\.\s*Tentar novamente$/;
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

/** The month's figures: net sales R$ 450,00 over 3 sales and a result of R$ 120,00. */
const FIXTURE = {
  netSalesCents: 45_000,
  operatingResultCents: 12_000,
  sales: 3,
};

type GoalKind = "net_sales" | "operating_result" | "sale_count";
type GoalStatus = "active" | "cancelled" | "completed" | "missed";

interface TargetChange {
  changedAt: string;
  newTarget: string;
  previousTarget: string;
}

interface StoredGoal {
  achievedValue: string | null;
  changes: TargetChange[];
  createdAt: string;
  endsOn: string;
  id: string;
  kind: GoalKind;
  name: string | null;
  settledAt: string | null;
  startsOn: string;
  status: GoalStatus;
  target: string;
  updatedAt: string;
  version: number;
}

type GoalSeed = Partial<StoredGoal> & Pick<StoredGoal, "kind" | "target">;

/** "1000.00" as 100000, "50" as 50 for a count: integer units, never floats. */
function unitsOf(kind: GoalKind, text: string): number {
  if (kind === "sale_count") {
    return Number(text);
  }
  const [whole = "0", fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(`${fraction}00`.slice(0, 2));
}

function moneyText(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

function valueText(kind: GoalKind, units: number): string {
  return kind === "sale_count" ? String(units) : moneyText(units);
}

function targetText(kind: GoalKind, text: string): string {
  return kind === "sale_count"
    ? String(Number(text))
    : moneyText(unitsOf(kind, text));
}

/** The figures exist in October 2026 only: a period outside it measures nothing. */
function measureOf(goal: StoredGoal, figures: typeof FIXTURE): number {
  if (goal.startsOn > "2026-10-31" || goal.endsOn < "2026-10-01") {
    return 0;
  }
  if (goal.kind === "sale_count") {
    return figures.sales;
  }
  return goal.kind === "net_sales"
    ? figures.netSalesCents
    : figures.operatingResultCents;
}

function percentOf(value: number, target: number): string | null {
  if (value <= 0) {
    return null;
  }
  const tenths = Math.floor((value * 1000) / target);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

function summary(from: string, to: string) {
  return {
    cards: {
      items: 5,
      marginPercent: "53.33",
      netSales: moneyText(FIXTURE.netSalesCents),
      operatingResult: moneyText(FIXTURE.operatingResultCents),
      salesCount: FIXTURE.sales,
      ticket: "150.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "200.00",
      commercialSurcharges: "0.00",
      contributionMargin: "240.00",
      discounts: "30.00",
      estimatedOperatingResult: moneyText(FIXTURE.operatingResultCents),
      grossProfit: "250.00",
      grossSales: "500.00",
      linkedExpenses: "0.00",
      netSales: moneyText(FIXTURE.netSalesCents),
      operatingExpenses: "120.00",
      processingFees: "10.00",
      returns: "20.00",
    },
    generatedAt: NOW,
    period: { from, to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 3,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 1,
      processingFeesUnknown: 0,
      salesCount: FIXTURE.sales,
    },
  };
}

class FakeGoalServer {
  readonly goals: StoredGoal[] = [];
  /** Calls to `goal.create` that were answered, in order. */
  readonly created: Record<string, unknown>[] = [];
  /** When set, `goal.list` answers this ORPC error instead of the goals. */
  listFailure: { code: string; status: number } | null = null;
  /** When set, `goal.list` waits for it before answering: the screen is held in its first read. */
  listGate: Promise<void> | null = null;
  /** How many of the next listings answer 503 before the server recovers (an isolate killed for CPU). */
  listUnavailable = 0;
  /** Every listing that reached the server, the failed ones included. */
  listCalls = 0;
  /** When set, `goal.cancel` answers this ORPC error and the goal is left as it was. */
  cancelFailure: { code: string; status: number } | null = null;
  /** When set, `goal.update` answers this ORPC error and the goal is left as it was. */
  updateFailure: { code: string; status: number } | null = null;
  /** The figures of the month; a test can change them. */
  readonly figures = { ...FIXTURE };
  private lastId = 0;

  /** A goal that already exists when the screen opens. */
  seed(input: GoalSeed): StoredGoal {
    this.lastId += 1;
    const goal: StoredGoal = {
      achievedValue: null,
      changes: [],
      createdAt: "2026-10-01T12:00:00.000Z",
      endsOn: "2026-10-31",
      id: uuid(this.lastId),
      name: null,
      settledAt: null,
      startsOn: "2026-10-01",
      status: "active",
      updatedAt: "2026-10-01T12:00:00.000Z",
      version: 1,
      ...input,
    };
    this.goals.push(goal);
    return goal;
  }

  /** Another device changed the goal: its version moves on. */
  touch(id: string) {
    const goal = this.find(id);
    if (goal) {
      goal.version += 1;
    }
  }

  handle(procedure: string, input: Record<string, unknown>) {
    switch (procedure) {
      case "report/periodSummary":
        return this.ok(summary(String(input.from), String(input.to)));
      case "goal/list":
        return this.list(input);
      case "goal/create":
        return this.create(input);
      case "goal/update":
        return this.update(input);
      case "goal/cancel":
        return this.cancel(input);
      case "goal/targetChanges":
        return this.targetChanges(input);
      default:
        return this.fail("NOT_FOUND", 404);
    }
  }

  private find(id: unknown) {
    return this.goals.find((goal) => goal.id === id);
  }

  /** What listing does on the server: settle by the figures, then read. */
  private settle() {
    for (const goal of this.goals.filter((item) => item.status === "active")) {
      const value = measureOf(goal, this.figures);
      const reached = value >= unitsOf(goal.kind, goal.target);
      if (reached || goal.endsOn < TODAY) {
        goal.status = reached ? "completed" : "missed";
        goal.achievedValue = valueText(goal.kind, value);
        goal.settledAt = NOW;
        goal.updatedAt = NOW;
        goal.version += 1;
      }
    }
  }

  private wire(
    goal: StoredGoal,
    organizationId: unknown,
    withProgress: boolean
  ) {
    const { changes: _changes, ...rest } = goal;
    let progress: {
      percent: string | null;
      periodEnded: boolean;
      reached: boolean;
      value: string;
    } | null = null;
    if (withProgress && goal.status === "active") {
      const value = measureOf(goal, this.figures);
      progress = {
        percent: percentOf(value, unitsOf(goal.kind, goal.target)),
        periodEnded: goal.endsOn < TODAY,
        reached: false,
        value: valueText(goal.kind, value),
      };
    }
    return {
      ...rest,
      organizationId: String(organizationId),
      paused: false,
      progress,
    };
  }

  private list(input: Record<string, unknown>) {
    this.listCalls += 1;
    if (this.listUnavailable > 0) {
      this.listUnavailable -= 1;
      return this.fail("SERVICE_UNAVAILABLE", 503);
    }
    if (this.listFailure) {
      return this.fail(this.listFailure.code, this.listFailure.status);
    }
    this.settle();
    return this.ok({
      goals: this.goals.map((goal) =>
        this.wire(goal, input.organizationId, true)
      ),
    });
  }

  private create(input: Record<string, unknown>) {
    const kind = input.kind as GoalKind;
    const target = unitsOf(kind, String(input.target));
    const startsOn = String(input.startsOn);
    const endsOn = String(input.endsOn);
    const days =
      (Date.parse(`${endsOn}T00:00:00Z`) -
        Date.parse(`${startsOn}T00:00:00Z`)) /
        86_400_000 +
      1;
    if (!(target > 0) || endsOn < startsOn || days > 366) {
      return this.fail("BAD_REQUEST", 400);
    }
    this.created.push(input);
    const goal = this.seed({
      endsOn,
      kind,
      name: typeof input.name === "string" ? input.name : null,
      startsOn,
      target: targetText(kind, String(input.target)),
    });
    return this.ok(this.wire(goal, input.organizationId, false));
  }

  private editable(input: Record<string, unknown>) {
    const goal = this.find(input.id);
    if (!goal) {
      return { failure: this.fail("NOT_FOUND", 404) };
    }
    if (goal.status !== "active" || goal.version !== input.expectedVersion) {
      return { failure: this.fail("CONFLICT", 409) };
    }
    return { goal };
  }

  private update(input: Record<string, unknown>) {
    if (this.updateFailure) {
      return this.fail(this.updateFailure.code, this.updateFailure.status);
    }
    const { failure, goal } = this.editable(input);
    if (!goal) {
      return failure;
    }
    if (typeof input.name === "string" || input.name === null) {
      goal.name = input.name?.trim() || null;
    }
    if (typeof input.target === "string") {
      const target = targetText(goal.kind, input.target);
      if (target !== goal.target) {
        goal.changes.push({
          changedAt: NOW,
          newTarget: target,
          previousTarget: goal.target,
        });
        goal.target = target;
      }
    }
    goal.version += 1;
    goal.updatedAt = NOW;
    return this.ok({
      changed: true,
      goal: this.wire(goal, input.organizationId, false),
    });
  }

  private cancel(input: Record<string, unknown>) {
    if (this.cancelFailure) {
      return this.fail(this.cancelFailure.code, this.cancelFailure.status);
    }
    const { failure, goal } = this.editable(input);
    if (!goal) {
      return failure;
    }
    goal.status = "cancelled";
    goal.version += 1;
    goal.updatedAt = NOW;
    return this.ok({
      changed: true,
      goal: this.wire(goal, input.organizationId, false),
    });
  }

  private targetChanges(input: Record<string, unknown>) {
    const goal = this.find(input.id);
    return goal
      ? this.ok({ changes: goal.changes })
      : this.fail("NOT_FOUND", 404);
  }

  private ok(json: unknown) {
    return { body: { json, meta: [] }, status: 200 };
  }

  private fail(code: string, status: number) {
    return {
      body: {
        json: { code, data: {}, defined: false, message: code, status },
        meta: [],
      },
      status,
    };
  }
}

async function installServer(page: Page, server: FakeGoalServer) {
  await page.route("**/rpc/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const procedure = url.pathname.replace(rpcPrefix, "");
    const body = route.request().postDataJSON() as {
      json?: Record<string, unknown>;
    } | null;
    if (procedure === "goal/list" && server.listGate) {
      await server.listGate;
    }
    const answer = server.handle(procedure, body?.json ?? {});
    await route.fulfill({
      body: JSON.stringify(answer.body),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
      status: answer.status,
    });
  });
}

async function openDashboard(page: Page, server: FakeGoalServer, extra = "") {
  // the screen reads today's date from the browser: October 2026
  await page.clock.setFixedTime(new Date(NOW));
  await installServer(page, server);
  await serveLabWorker(page);
  await page.goto(`/offline-screens-lab?screen=dashboard${extra}`);
  await startLab(page);
}

/** The lab's start, again after a reload. The form opened by `?meta=nova` hides the page from the reader. */
async function startLab(page: Page) {
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(
    page.getByRole("heading", {
      exact: true,
      includeHidden: true,
      level: 1,
      name: "Resultado",
    })
  ).toBeVisible({ timeout: 20_000 });
}

/** Opens the screen on its Metas tab, a region of its own (the Resultado tab is the one it opens on). */
async function openGoals(page: Page, server: FakeGoalServer) {
  await openDashboard(page, server);
  await page.getByRole("tab", { name: "Metas" }).click();
  const region = page.getByRole("region", { exact: true, name: "Metas" });
  await expect(region).toBeVisible();
  // the tab is the title: the panel does not repeat it as an h2 of its own (AC-13.2)
  await expect(
    region.getByRole("heading", { exact: true, level: 2, name: "Metas" })
  ).toHaveCount(0);
}

const card = (page: Page, title: string): Locator =>
  page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { exact: true, name: title }) });

/** Picks an option of a Base UI select: its list opens in a portal, on the page. */
async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { exact: true, name: label }).click();
  await page.getByRole("option", { exact: true, name: option }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

const goalActions = (page: Page) =>
  page.getByRole("button", { name: goalActionName });

/** "Cancelar meta" lives in the "…" menu at the corner of the card: open the menu, then choose the item. */
async function chooseCancel(goal: Locator, title: string) {
  await goal.getByRole("button", { name: `Mais ações para ${title}` }).click();
  await goal
    .page()
    .getByRole("menuitem", { name: `Cancelar meta ${title}` })
    .click();
}

test("cria uma meta e mostra o progresso com a barra", async ({ page }) => {
  const server = new FakeGoalServer();
  await openGoals(page, server);

  const empty = page
    .getByRole("status")
    .filter({ hasText: "Nenhuma meta ainda" });
  await expect(empty.getByText("Nenhuma meta ainda")).toBeVisible();
  await expect(
    page
      .getByRole("region", { exact: true, name: "Metas" })
      .getByRole("heading", { exact: true, level: 2, name: "Metas" })
  ).toHaveCount(0);
  await expect(empty.getByText("Crie uma para acompanhar")).toHaveCount(0);
  await expect(
    empty.getByText("Defina quanto quer vender num período")
  ).toBeVisible();
  const [title, support] = await Promise.all([
    empty.locator("[data-empty-title]").innerText(),
    empty.locator("p:not([data-empty-title])").innerText(),
  ]);
  expect(title.length).toBeLessThanOrEqual(60);
  expect(support.length).toBeLessThanOrEqual(100);
  // the one button that opens the form is the header's; the empty list only says what is missing
  await expect(page.getByRole("button", { name: "Nova meta" })).toHaveCount(1);
  await expect(empty.getByRole("button")).toHaveCount(0);
  expect(await axeFaults(page, "[data-empty-state]")).toEqual([]);
  expect(await emptyIconFaults(page, 1)).toEqual([]);
  // no goal in progress: the tab has no count (AC-13)
  await expect(
    page.getByRole("tab", { exact: true, name: "Metas" })
  ).toBeVisible();
  await page.getByRole("button", { name: "Nova meta" }).click();

  // the period starts as the current month: the tab does not follow the period of the Resultado (AC-15)
  await expect(datePickerButton(page, "Período da meta")).toHaveAccessibleName(
    "Período da meta, 01/10 a 31/10"
  );
  await page.locator("#goal-create-name").fill("Meta de outubro");
  await page.locator("#goal-create-target").fill("1.000,00");
  await page.getByRole("button", { name: "Criar meta" }).click();

  await expect(page.getByText("Meta criada.")).toBeVisible();
  expect(server.created[0]).toMatchObject({
    endsOn: "2026-10-31",
    kind: "net_sales",
    name: "Meta de outubro",
    startsOn: "2026-10-01",
    target: "1000.00",
  });

  const created = card(page, "Meta de outubro");
  await expect(
    created.getByRole("button", { name: EDIT_BUTTON })
  ).toBeVisible();
  await expect(created).toContainText("Vendas líquidas");
  await expect(created).toContainText("1 a 31/10");
  await expect(created).toContainText("R$ 450,00");
  await expect(created).toContainText("R$ 1.000,00");
  await expect(created).toContainText("45,0%");
  const bar = created.getByRole("progressbar");
  await expect(bar).toHaveAttribute("aria-valuenow", "45");
  await expect(bar).toHaveAttribute("aria-valuemax", "100");
  await expect(bar).toHaveAttribute("aria-valuetext", fortyFivePercent);
  // the form closed
  await expect(page.locator("#goal-create-target")).toHaveCount(0);
  // and the tab counts the goal in progress, for a screen reader too
  await expect(
    page.getByRole("tab", { exact: true, name: "Metas 1 em andamento" })
  ).toBeVisible();
});

for (const width of FORM_WIDTHS) {
  test(`Nova meta a ${width} px: o formulário abre, cancela e salva na tela inteira do celular ou no diálogo central`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(sizeFor(width));
    const server = new FakeGoalServer();
    await openGoals(page, server);
    const openForm = page.getByRole("button", { name: "Nova meta" });
    await openForm.click();
    const dialog = page.getByRole("dialog", { name: "Nova meta" });
    await expect(dialog).toBeVisible();
    // a frase de apoio diz de onde vem o período, sem apontar para o que o véu esconde
    await expect(
      dialog.getByText(
        "Começa em outubro de 2026 e mede os mesmos números do Resultado."
      )
    ).toBeVisible();
    await expect(
      dialog.getByRole("combobox", { name: "O que medir" })
    ).toBeFocused();
    await expectFormDialogLayout(dialog, width);

    // Esc sem digitar não guarda nada, nem o que foi digitado e apagado: reabrir traz o formulário como começou
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openForm.click();
    await expect(dialog.locator("#goal-create-target")).toHaveValue("");
    await dialog.locator("#goal-create-target").fill("5");
    await dialog.locator("#goal-create-target").fill("");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await openForm.click();
    await expect(dialog.locator("#goal-create-target")).toHaveValue("");

    await dialog.locator("#goal-create-target").fill("1.000,00");
    if (width < 760) {
      await expectKeyboardKeepsMainButton(
        page,
        dialog,
        dialog.getByRole("button", { name: "Criar meta" })
      );
    }

    // Esc guarda o rascunho (só em memória): o formulário fecha, o foco volta e o mesmo formulário o traz de volta
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    await openForm.click();
    await expect(dialog.locator("#goal-create-target")).toHaveValue("1.000,00");

    await dialog.getByRole("button", { exact: true, name: "Cancelar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    expect(server.created).toHaveLength(0);

    // o que foi digitado não fica para a próxima vez, e salvar fecha o formulário e diz o resultado
    await openForm.click();
    await expect(dialog.locator("#goal-create-target")).toHaveValue("");
    await dialog.locator("#goal-create-target").fill("1.000,00");
    await dialog.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText("Meta criada.")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(server.created).toHaveLength(1);
  });
}

/**
 * The step back of a phone closes the form dialog (DESIGN.md, "Diálogo de formulário"): its entry in the history,
 * at the same address, is the one the step back takes. The gallery proves two dialogs and each way of closing
 * (`e2e-pwa/dialog-voltar.e2e.ts`); here, the screen with its draft, the fresh tab, the reload and the address.
 */
test.describe("no celular, o voltar fecha a Nova meta", () => {
  test.skip(
    ({ isMobile }) => !isMobile,
    "o voltar só fecha o Dialog de tela inteira, abaixo de 760 px"
  );

  /** The page the screen was opened from: a step back that leaves the screen lands there. */
  const BEFORE = "/offline-poc?release=1";
  const dialogEntry = (page: Page) =>
    page.evaluate(() => history.state?.polarisDialog ?? null);
  const target = (page: Page) => page.locator("#goal-create-target");

  test("guarda o rascunho, devolve o foco ao botão, e Salvar retira a entrada: o voltar seguinte sai", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    await page.goto(BEFORE);
    await openGoals(page, server);
    const before = await page.evaluate(() => history.length);
    const openForm = page.getByRole("button", { name: "Nova meta" });
    await openForm.click();
    const dialog = page.getByRole("dialog", { name: "Nova meta" });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    await target(page).fill("1.000,00");

    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(LAB_ADDRESS);
    await expect(openForm).toBeFocused();
    expect(server.created).toHaveLength(0);

    // the draft is there, and saving closes the form and takes its entry out
    await openForm.click();
    await expect(target(page)).toHaveValue("1.000,00");
    await dialog.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText("Meta criada.")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(server.created).toHaveLength(1);
    await expect.poll(() => dialogEntry(page)).toBeNull();

    await page.goBack();
    await expect(page).toHaveURL(BEFORE);
  });

  test("com o envio em andamento o voltar não fecha, a entrada volta, e o envio termina como sempre", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    await page.goto(BEFORE);
    await openGoals(page, server);
    // the answer to the save waits for the test
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/rpc/goal/create", async (route) => {
      await answered;
      await route.fallback();
    });
    const openForm = page.getByRole("button", { name: "Nova meta" });
    await openForm.click();
    const dialog = page.getByRole("dialog", { name: "Nova meta" });
    await target(page).fill("1.000,00");
    await dialog.getByRole("button", { name: "Criar meta" }).click();

    await page.goBack();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(LAB_ADDRESS);
    // the entry is back on top: the next step back is the dialog's again
    await expect.poll(() => dialogEntry(page)).not.toBeNull();

    answer();
    await expect(page.getByText("Meta criada.")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(server.created).toHaveLength(1);
    await expect.poll(() => dialogEntry(page)).toBeNull();
    await page.goBack();
    await expect(page).toHaveURL(BEFORE);
  });

  test("aba recém-aberta: a entrada do Dialog é a primeira, o voltar fecha e fica na tela", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    await openGoals(page, server);
    // a tab opened on the screen by a link: the screen is its first entry (Playwright's tab starts with about:blank)
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.resetNavigationHistory");
    expect(await page.evaluate(() => history.length)).toBe(1);
    const openForm = page.getByRole("button", { name: "Nova meta" });
    await openForm.click();
    await target(page).fill("1.000,00");
    expect(await page.evaluate(() => history.length)).toBe(2);

    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(LAB_ADDRESS);
    await expect(openForm).toBeFocused();
    // back on the first entry: nothing of the dialog is left, and the next step back leaves the tab
    await expect.poll(() => dialogEntry(page)).toBeNull();
    expect(await page.evaluate(() => history.length)).toBe(2);
    await openForm.click();
    await expect(target(page)).toHaveValue("1.000,00");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => dialogEntry(page)).toBeNull();
    // nothing behind the screen: the next step back leaves the tab
    expect(await page.goBack()).toBeNull();
    await expect(page).toHaveURL(LAB_ADDRESS);
  });

  test("recarregar com o Dialog aberto: a tela volta sem ele e o primeiro voltar sai", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    await page.goto(BEFORE);
    await openGoals(page, server);
    await page.getByRole("button", { name: "Nova meta" }).click();
    await target(page).fill("1.000,00");
    await expect.poll(() => dialogEntry(page)).not.toBeNull();
    // each document from here on counts itself: stepping over the entry must not load the page a second time
    await page.addInitScript(() => {
      const key = "t408-documents";
      sessionStorage.setItem(
        key,
        String(Number(sessionStorage.getItem(key) ?? "0") + 1)
      );
    });

    await page.reload();
    // the entry left behind is stepped over as the screen loads, inside the same page: no second load
    await expect.poll(() => dialogEntry(page)).toBeNull();
    await expect(page).toHaveURL(LAB_ADDRESS);
    expect(
      await page.evaluate(() => sessionStorage.getItem("t408-documents"))
    ).toBe("1");
    await startLab(page);
    await page.getByRole("tab", { name: "Metas" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // the draft lived in memory only: the form opens as it starts
    await page.getByRole("button", { name: "Nova meta" }).click();
    await expect(target(page)).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(BEFORE);
  });

  test("aberto pelo endereço (?meta=nova): o voltar fecha tirando o parâmetro, sem uma segunda entrada", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    await page.goto(BEFORE);
    const before = await page.evaluate(() => history.length);
    await openDashboard(page, server, "&meta=nova");
    const dialog = page.getByRole("dialog", { name: "Nova meta" });
    await expect(dialog).toBeVisible();
    // the address of the screen and one entry for the dialog, both without the link
    expect(await page.evaluate(() => history.length)).toBe(before + 2);
    expect(new URL(page.url()).searchParams.get("meta")).toBeNull();
    await target(page).fill("1.000,00");

    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(LAB_ADDRESS);
    const url = new URL(page.url());
    expect(url.searchParams.get("meta")).toBeNull();
    // the address keeps the Metas tab, as the link left it
    expect(url.searchParams.get("aba")).toBe("metas");
    await expect(
      page.getByRole("region", { exact: true, name: "Metas" })
    ).toBeVisible();

    const openForm = page.getByRole("button", { name: "Nova meta" });
    await openForm.click();
    await expect(target(page)).toHaveValue("1.000,00");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => dialogEntry(page)).toBeNull();

    await page.goBack();
    await expect(page).toHaveURL(BEFORE);
  });
});

for (const address of ["&aba=metas", "&meta=lista"]) {
  test(`o endereço ${address.slice(1)} abre a aba Metas, e a aba fica no endereço sem o parâmetro antigo`, async ({
    page,
  }) => {
    await openDashboard(page, new FakeGoalServer(), address);
    await expect(page.getByRole("tab", { name: "Metas" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(
      page.getByRole("region", { exact: true, name: "Metas" })
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const url = new URL(page.url());
    expect(url.searchParams.get("aba")).toBe("metas");
    expect(url.searchParams.get("meta")).toBeNull();
  });
}

test("aberto pelo endereço (?meta=nova) no desktop: o Esc devolve o foco ao Nova meta da linha do título", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await openDashboard(page, new FakeGoalServer(), "&meta=nova");
  await expect(page.getByRole("dialog", { name: "Nova meta" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const openForm = page
    .locator("[data-title-actions]")
    .getByRole("button", { name: "Nova meta" });
  await expect(openForm).toBeFocused();
});

test("uma meta que chegou ao alvo vira Concluída e continua concluída", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  await openGoals(page, server);

  await page.getByRole("button", { name: "Nova meta" }).click();
  await choose(page, "O que medir", "Número de vendas");
  await page.locator("#goal-create-target").fill("3");
  await page.getByRole("button", { name: "Criar meta" }).click();

  await expect(page.getByText("Meta criada.")).toBeVisible();
  // the sentence under the heading says it before the card does
  await expect(
    page.getByText("Os números das metas também são estimativas.")
  ).toBeVisible();
  const done = card(page, "Número de vendas");
  await expect(done).toContainText("Concluída");
  await expect(done).toContainText("Meta batida: 3 de 3 vendas.");
  await expect(page.getByRole("heading", { name: "Encerradas" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Em andamento" })).toHaveCount(
    0
  );
  await expect(goalActions(page)).toHaveCount(0);

  // reading again changes nothing: it stays completed
  await page.getByRole("button", { name: "Atualizar metas" }).click();
  await expect(card(page, "Número de vendas")).toContainText("Concluída");
  expect(server.goals[0]?.status).toBe("completed");
});

test("edita o alvo e mostra o histórico de mudanças", async ({ page }) => {
  const server = new FakeGoalServer();
  const seeded = server.seed({ kind: "sale_count", target: "10" });
  await openGoals(page, server);

  const goal = card(page, "Número de vendas");
  await expect(goal.getByRole("button", { name: EDIT_BUTTON })).toBeVisible();
  await expect(goal).toContainText("3 de 10 vendas");
  await expect(goal.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "30"
  );

  await goal
    .getByRole("button", { name: "Editar meta Número de vendas" })
    .click();
  await page.locator(`#goal-edit-${seeded.id}-target`).fill("5");
  await page.getByRole("button", { name: "Salvar alterações" }).click();

  await expect(page.getByText("Meta atualizada.")).toBeVisible();
  await expect(goal).toContainText("3 de 5 vendas");
  await expect(goal.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "60"
  );
  // the form closed
  await expect(page.locator(`#goal-edit-${seeded.id}-target`)).toHaveCount(0);

  await goal.getByRole("button", { name: "Mudanças da meta" }).click();
  await expect(goal.getByRole("listitem")).toHaveText(
    "de 10 para 5 em 14/10/2026"
  );
});

test("com Esconder valores ligado (v7 § 6), a aba Metas também esconde os reais e deixa a porcentagem", async ({
  page,
}) => {
  // the choice was made on the Início or on the Resultado: it is the device's
  await page.addInitScript(() =>
    localStorage.setItem("polaris-valores", "escondidos")
  );
  const server = new FakeGoalServer();
  server.seed({
    kind: "net_sales",
    name: "Meta de outubro",
    target: "1000.00",
  });
  await openGoals(page, server);
  const goal = card(page, "Meta de outubro");
  await expect(goal).toContainText("45,0%");
  await expect(goal).toContainText("R$ ••••");
  await expect(goal).not.toContainText(AN_AMOUNT);
  await expect(goal.getByRole("progressbar")).toHaveAttribute(
    "aria-valuetext",
    "valor escondido de valor escondido, 45,0%. Adiantada: o esperado até hoje era 42%."
  );
  // the pace is not a value: the word and the mark stay with the values hidden
  await expect(goal.locator("[data-pace]")).toContainText("Adiantada");
  await expect(goal.locator("[data-slot=progress-marker]")).toBeAttached();
  await expectGeist(
    goal.locator('[data-slot="progress-value"]'),
    "o percentual com os valores escondidos"
  );
});

test("o percentual e os valores do progresso da meta são Geist, como o nome", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({
    kind: "net_sales",
    name: "Meta de outubro",
    target: "1000.00",
  });
  await openGoals(page, server);
  const goal = card(page, "Meta de outubro");
  await expect(goal).toContainText("45,0%");
  await expectGeist(
    goal.locator('[data-slot="progress-value"]'),
    "o percentual do progresso"
  );
  await expectGeist(
    goal.getByRole("heading", { name: "Meta de outubro" }),
    "o nome da meta"
  );
  await expectGeist(
    goal.locator('[data-slot="progress"] > span'),
    "o valor e o alvo da meta"
  );
  await expect(
    goal.locator('[data-slot="progress"] [data-figure]')
  ).toHaveCount(0);
});

test("o histórico de uma meta sem mudanças diz que o alvo nunca mudou", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Intacta", target: "2000.00" });
  await openGoals(page, server);

  await card(page, "Intacta")
    .getByRole("button", { name: "Mudanças da meta" })
    .click();
  await expect(page.getByText("O valor da meta nunca mudou.")).toBeVisible();
});

test("as mudanças da meta ocupam a mesma altura esperando a resposta e depois dela, com mudança e sem", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  const changedName = "Com mudança";
  const intactName = "Intacta";
  const cases = [
    {
      goal: server.seed({
        changes: [{ changedAt: NOW, newTarget: "5", previousTarget: "10" }],
        kind: "sale_count",
        name: changedName,
        target: "5",
      }),
      name: changedName,
      text: "de 10 para 5 em 14/10/2026",
    },
    {
      goal: server.seed({
        kind: "net_sales",
        name: intactName,
        target: "2000.00",
      }),
      name: intactName,
      text: "O valor da meta nunca mudou.",
    },
  ];
  await openGoals(page, server);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/rpc/goal/targetChanges", async (route) => {
    await gate;
    await route.fallback();
  });
  const heightOf = async (body: Locator) =>
    (await body.boundingBox())?.height ?? 0;

  const openHistory = (name: string) =>
    card(page, name).getByRole("button", { name: "Mudanças da meta" }).click();
  // one pointer: two clicks at once would interleave their press and release
  await openHistory(changedName);
  await openHistory(intactName);
  const waiting = await Promise.all(
    cases.map(async (item) => {
      const body = page.locator(`#goal-history-${item.goal.id}`);
      await expect(body.getByRole("status")).toBeVisible();
      return { ...item, body, before: await heightOf(body) };
    })
  );
  release();
  await Promise.all(
    waiting.map(async ({ before, body, name, text }) => {
      await expect(body.getByText(text)).toBeVisible();
      await expect(body.getByRole("status")).toHaveCount(0);
      const after = await heightOf(body);
      expect(before, `${name}: a espera tem altura`).toBeGreaterThan(10);
      expect(
        Math.abs(after - before),
        `${name}: esperando ${before} px, com a resposta ${after} px`
      ).toBeLessThanOrEqual(1);
    })
  );
});

test("cancela a meta só depois da confirmação", async ({ page }) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Meta de vendas", target: "1000.00" });
  await openGoals(page, server);

  const goal = card(page, "Meta de vendas");
  const dialog = page.getByRole("dialog");
  await chooseCancel(goal, "Meta de vendas");
  await expect(dialog).toContainText("Não dá para desfazer.");
  expect(server.goals[0]?.status).toBe("active");

  // back out: nothing was cancelled
  await dialog.getByRole("button", { name: "Manter meta" }).click();
  await expect(dialog).toHaveCount(0);
  expect(server.goals[0]?.status).toBe("active");

  await chooseCancel(goal, "Meta de vendas");
  await dialog.getByRole("button", { name: "Cancelar meta" }).click();

  await expect(page.getByText("Meta cancelada.")).toBeVisible();
  expect(server.goals[0]?.status).toBe("cancelled");
  await expect(card(page, "Meta de vendas")).toContainText("Cancelada");
  await expect(card(page, "Meta de vendas")).toContainText(
    "Cancelada em 14/10/2026"
  );
  await expect(goalActions(page)).toHaveCount(0);
});

test("uma falha ao cancelar fecha o diálogo, diz o que houve sob o título e leva o foco a Metas", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Meta de vendas", target: "1000.00" });
  server.cancelFailure = { code: "BAD_REQUEST", status: 400 };
  await openGoals(page, server);

  const goal = card(page, "Meta de vendas");
  const dialog = page.getByRole("dialog");
  await chooseCancel(goal, "Meta de vendas");
  await dialog.getByRole("button", { name: "Cancelar meta" }).click();

  // the dialog closes with any answer; what happened is said right under the heading
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText("Não foi possível concluir a alteração. Tente novamente.")
  ).toBeVisible();
  await expect(
    page.getByRole("region", { exact: true, name: "Metas" })
  ).toBeFocused();
  // nothing was cancelled: the goal is still active, with its buttons
  expect(server.goals[0]?.status).toBe("active");
  await expect(card(page, "Meta de vendas")).not.toContainText("Cancelada");
  await expect(
    goal.getByRole("button", { name: "Mais ações para Meta de vendas" })
  ).toBeVisible();
});

test("uma falha ao salvar a edição mantém o diálogo aberto, com o digitado e o erro dentro dele", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  const seeded = server.seed({
    kind: "net_sales",
    name: "Meta de vendas",
    target: "1000.00",
  });
  server.updateFailure = { code: "BAD_REQUEST", status: 400 };
  await openGoals(page, server);

  await card(page, "Meta de vendas")
    .getByRole("button", { name: "Editar meta Meta de vendas" })
    .click();
  const dialog = page.getByRole("dialog");
  await page.locator(`#goal-edit-${seeded.id}-target`).fill("2000");
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();

  await expect(dialog.getByRole("alert")).toContainText(
    "Confira o nome e o valor da meta."
  );
  await expect(page.locator(`#goal-edit-${seeded.id}-target`)).toHaveValue(
    "2000"
  );
  expect(seeded.target).toBe("1000.00");

  // closing the dialog takes the notice off the list too: it was about an edit the person gave up
  await dialog.getByRole("button", { name: "Cancelar edição" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("as metas finais não têm editar nem cancelar", async ({ page }) => {
  const server = new FakeGoalServer();
  // active, but already at its target: reading settles it as completed
  server.seed({ kind: "net_sales", name: "Alcançada", target: "450.00" });
  // active, the period is over and the target was not reached: missed
  server.seed({
    endsOn: "2026-09-30",
    kind: "net_sales",
    name: "Setembro",
    startsOn: "2026-09-01",
    target: "1000.00",
  });
  server.seed({
    achievedValue: "10.00",
    kind: "net_sales",
    name: "Já cancelada",
    status: "cancelled",
    target: "900.00",
  });
  await openGoals(page, server);

  await expect(card(page, "Alcançada")).toContainText("Concluída");
  await expect(card(page, "Alcançada")).toContainText(
    "Meta batida: R$ 450,00 de R$ 450,00."
  );
  await expect(card(page, "Setembro")).toContainText("Não atingida");
  await expect(card(page, "Setembro")).toContainText(
    "Faltou: R$ 1.000,00 de R$ 1.000,00."
  );
  await expect(card(page, "Já cancelada")).toContainText("Cancelada");
  await expect(page.getByRole("heading", { name: "Encerradas" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Em andamento" })).toHaveCount(
    0
  );
  await expect(
    page
      .locator("[data-slot=card]")
      .filter({ has: page.getByRole("heading", { level: 3 }) })
  ).toHaveCount(3);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(goalActions(page)).toHaveCount(0);
});

test("a 760 px, o botão Mudanças da meta de duas metas encerradas lado a lado fica na mesma altura", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Alcançada", target: "450.00" });
  server.seed({
    endsOn: "2026-09-30",
    kind: "net_sales",
    name: "Setembro",
    startsOn: "2026-09-01",
    target: "1000.00",
  });
  await page.setViewportSize({ height: 900, width: 760 });
  await openGoals(page, server);

  const batida = card(page, "Alcançada");
  const faltou = card(page, "Setembro");
  await expect(batida).toContainText("Concluída");
  await expect(faltou).toContainText("Não atingida");
  const boxOf = async (target: Locator) => {
    const box = await target.boundingBox();
    if (!box) {
      throw new Error("elemento sem caixa na tela");
    }
    return box;
  };
  const buttonOf = (cardOf: Locator) =>
    cardOf.getByRole("button", { name: "Mudanças da meta" });
  const phraseOf = (cardOf: Locator) =>
    cardOf.locator("p", { hasText: PHRASE }).first();

  const [batidaBox, faltouBox] = [await boxOf(batida), await boxOf(faltou)];
  expect(batidaBox.y).toBe(faltouBox.y);
  expect(batidaBox.height).toBe(faltouBox.height);
  expect((await boxOf(phraseOf(faltou))).height).toBeGreaterThan(
    (await boxOf(phraseOf(batida))).height
  );
  expect((await boxOf(buttonOf(batida))).y).toBe(
    (await boxOf(buttonOf(faltou))).y
  );

  await buttonOf(faltou).click();
  await expect(buttonOf(faltou)).toHaveAttribute("aria-expanded", "true");
  const stretched = await boxOf(batida);
  const neighbourButton = await boxOf(buttonOf(batida));
  expect(
    stretched.y +
      stretched.height -
      (neighbourButton.y + neighbourButton.height)
  ).toBeLessThanOrEqual(16);
});

test("a meta que ainda não começou diz quando começa", async ({ page }) => {
  const server = new FakeGoalServer();
  server.seed({
    endsOn: "2026-11-30",
    kind: "sale_count",
    name: "Novembro",
    startsOn: "2026-11-01",
    target: "20",
  });
  await openGoals(page, server);

  const goal = card(page, "Novembro");
  await expect(goal.getByRole("button", { name: EDIT_BUTTON })).toBeVisible();
  await expect(goal).toContainText("Ainda não começou · começa em 01/11");
  await expect(goal.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0"
  );
});

test("o operacional estimado negativo mostra a barra vazia", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({
    kind: "operating_result",
    name: "Resultado",
    target: "5000.00",
  });
  // the month closes with a loss: the server answers no percent
  server.figures.operatingResultCents = -8000;
  await openGoals(page, server);

  const shown = card(page, "Resultado");
  await expect(shown).toContainText("−R$ 80,00");
  await expect(shown).toContainText("0%");
  await expect(shown.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0"
  );
});

test("uma versão antiga mostra o conflito e atualiza a lista", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  const seeded = server.seed({
    kind: "net_sales",
    name: "Disputada",
    target: "1000.00",
  });
  await openGoals(page, server);

  const goal = card(page, "Disputada");
  await goal.getByRole("button", { name: "Editar meta Disputada" }).click();
  await page.locator(`#goal-edit-${seeded.id}-target`).fill("2000");

  // another device changes the goal first
  server.touch(seeded.id);
  await page.getByRole("button", { name: "Salvar alterações" }).click();

  await expect(page.getByRole("alert")).toContainText(
    "Esta meta mudou em outro lugar"
  );
  expect(seeded.target).toBe("1000.00");
  // the form closed and the list was read again
  await expect(page.locator(`#goal-edit-${seeded.id}-target`)).toHaveCount(0);
  await expect(card(page, "Disputada")).toContainText("R$ 1.000,00");
});

test("a validação mostra o erro junto do campo e não envia nada", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  await openGoals(page, server);

  await page.getByRole("button", { name: "Nova meta" }).click();
  await page.getByRole("button", { name: "Criar meta" }).click();

  await expect(page.getByText("Informe o valor da meta.")).toBeVisible();
  await expect(page.locator("#goal-create-target")).toHaveAttribute(
    "aria-invalid",
    "true"
  );
  expect(server.created).toHaveLength(0);

  // a period over 366 days is refused before it is sent
  await page.locator("#goal-create-target").fill("100");
  await pickPeriod(page, "Período da meta", "2026-10-01", "2027-12-31");
  await page.getByRole("button", { name: "Criar meta" }).click();
  await expect(
    page.getByText("O período não pode passar de 366 dias.")
  ).toBeVisible();
  expect(server.created).toHaveLength(0);
});

for (const viewport of FORM_VIEWPORTS) {
  test(`o período da meta, a ${viewport.name} px: escolhe dois dias, o inverso se ordena, limpar pede o período e o erro some ao escolher`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const server = new FakeGoalServer();
    await openGoals(page, server);
    await page.getByRole("button", { name: "Nova meta" }).click();
    await page.locator("#goal-create-target").fill("100");

    // the second day is before the first: the range is made in order, so "Termina em antes de Começa em" cannot exist
    await pickPeriod(page, "Período da meta", "2026-10-20", "2026-10-10");
    await expect(
      datePickerButton(page, "Período da meta")
    ).toHaveAccessibleName("Período da meta, 10/10 a 20/10");

    // "Limpar" empties the period; sending it says what is missing, at the field
    const popup = await openDatePicker(page, "Período da meta");
    await popup.getByRole("button", { name: "Limpar" }).click();
    await expect(popup).toBeHidden();
    await expect(
      datePickerButton(page, "Período da meta")
    ).toHaveAccessibleName("Período da meta, Escolher período");
    await page.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText("Escolha o período da meta.")).toBeVisible();
    await expect(datePickerButton(page, "Período da meta")).toBeFocused();
    await expect(datePickerButton(page, "Período da meta")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(server.created).toHaveLength(0);

    // choosing again clears the error and sends the period as the days it was made of
    const again = await openDatePicker(page, "Período da meta");
    await touchDay(again, "2026-10-05");
    await touchDay(again, "2026-10-25");
    await expect(again).toBeHidden();
    await expect(page.getByText("Escolha o período da meta.")).toHaveCount(0);
    await page.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText("Meta criada.")).toBeVisible();
    expect(server.created[0]).toMatchObject({
      endsOn: "2026-10-25",
      startsOn: "2026-10-05",
    });
  });
}

test("o atalho Este mês do período da meta é o mês inteiro, do dia 1 ao último dia, e não até hoje", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  await openGoals(page, server);
  await page.getByRole("button", { name: "Nova meta" }).click();
  await page.locator("#goal-create-target").fill("100");
  const popup = await openDatePicker(page, "Período da meta");
  await popup
    .getByRole("group", { name: "Atalhos do período" })
    .getByRole("button", { exact: true, name: "Este mês" })
    .click();
  await expect(popup).toBeHidden();
  await expect(datePickerButton(page, "Período da meta")).toHaveAccessibleName(
    "Período da meta, 01/10 a 31/10"
  );
  await page.getByRole("button", { name: "Criar meta" }).click();
  await expect(page.getByText("Meta criada.")).toBeVisible();
  expect(server.created[0]).toMatchObject({
    endsOn: "2026-10-31",
    startsOn: "2026-10-01",
  });
});

for (const viewport of FORM_VIEWPORTS) {
  test(`o período da meta, a ${viewport.name} px: dois toques fazem o período, sem campo de data digitada, e a altura do painel não muda`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const server = new FakeGoalServer();
    await openGoals(page, server);
    await page.getByRole("button", { name: "Nova meta" }).click();
    await page.locator("#goal-create-target").fill("100");

    const popup = await openDatePicker(page, "Período da meta");
    await expectNoTypedDates(popup);
    const opened = await panelHeight(popup);
    await popup.locator('button[data-day="2026-10-10"]').click();
    await expect(popup.getByText("Início 10/10.")).toBeVisible();
    expect(await panelHeight(popup)).toBeCloseTo(opened, 1);
    await popup.locator('button[data-day="2026-10-20"]').click();
    await expect(popup).toBeHidden();
    await expect(
      datePickerButton(page, "Período da meta")
    ).toHaveAccessibleName("Período da meta, 10/10 a 20/10");
    await page.getByRole("button", { name: "Criar meta" }).click();
    await expect(page.getByText("Meta criada.")).toBeVisible();
    expect(server.created[0]).toMatchObject({
      endsOn: "2026-10-20",
      startsOn: "2026-10-10",
    });
  });
}

for (const width of [360, 700]) {
  test(`a ${width} px "Nova meta" tem a altura de "Atualizar metas": 40 px`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width });
    await openGoals(page, new FakeGoalServer());
    const heightOf = (name: string) =>
      page
        .getByRole("button", { name })
        .evaluate((button) => button.getBoundingClientRect().height);
    const refresh = await heightOf("Atualizar metas");
    const create = await heightOf("Nova meta");
    expect(refresh, "Atualizar metas").toBe(40);
    expect(create, "Nova meta").toBe(refresh);
  });
}

test("a 360 px o período da meta abre no mês do período, e com pouco espaço só o mês rola: atalhos, a linha do início e Limpar ficam à vista", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  const server = new FakeGoalServer();
  await openGoals(page, server);
  await page.getByRole("button", { name: "Nova meta" }).click();
  // the field in the middle of the screen, as in the form at 360: neither above nor below is there room for the whole
  // popover (shortcuts, month and footer)
  await datePickerButton(page, "Período da meta").evaluate((button) =>
    button.scrollIntoView({ block: "center" })
  );
  const top = await datePickerButton(page, "Período da meta").evaluate(
    (button) => button.getBoundingClientRect().top
  );
  expect(top).toBeGreaterThan(300);
  expect(top).toBeLessThan(440);
  const popup = await openDatePicker(page, "Período da meta");
  // one month at 360: the month of the start of `01/10` a `31/10`, never the one before it
  await expect(popup.getByText("Outubro de 2026")).toBeVisible();
  await expect(popup.getByText("Setembro de 2026")).toHaveCount(0);
  await popup.locator('button[data-day="2026-10-05"]').click();
  const whole = { ratio: 1 };
  await expect(popup.getByText(HALF_RANGE_NOTE)).toBeInViewport(whole);
  await expect(popup.getByRole("button", { name: "Limpar" })).toBeInViewport(
    whole
  );
  await expect(
    popup.getByRole("group", { name: "Atalhos do período" })
  ).toBeInViewport(whole);
  // the popover fits the screen; what does not fit is the month, which scrolls inside it
  // the popover is placed first and flipped and clamped a frame later: poll until it has settled
  await expect
    .poll(async () => {
      const box = await popup.boundingBox();
      return box && box.y >= 0 && box.y + box.height <= 740;
    })
    .toBe(true);
});

test("a 1280 px e pouca altura o mês rola só na vertical: nada cortado ao lado, atalhos e rodapé à vista", async ({
  page,
}) => {
  await page.setViewportSize({ height: 340, width: 1280 });
  const server = new FakeGoalServer();
  await openGoals(page, server);
  await page.getByRole("button", { name: "Nova meta" }).click();
  await datePickerButton(page, "Período da meta").evaluate((button) =>
    button.scrollIntoView({ block: "center" })
  );
  const popup = await openDatePicker(page, "Período da meta");
  await expect(popup.getByRole("grid")).toHaveCount(1);
  const months = popup.locator("[data-range-month]");
  const { clientHeight, clientWidth, scrollHeight, scrollWidth } =
    await months.evaluate((element) => ({
      clientHeight: element.clientHeight,
      clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight,
      scrollWidth: element.scrollWidth,
    }));
  // the room is short: the month scrolls, and only up and down
  expect(scrollHeight).toBeGreaterThan(clientHeight);
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  const whole = { ratio: 1 };
  await expect(
    popup.getByRole("group", { name: "Atalhos do período" })
  ).toBeInViewport(whole);
  await expect(popup.getByRole("button", { name: "Limpar" })).toBeInViewport(
    whole
  );
});

test("o calendário do período da meta se usa só com o teclado: setas andam pelos dias, Enter marca e Escape fecha", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  await openGoals(page, server);
  await page.getByRole("button", { name: "Nova meta" }).click();
  await datePickerButton(page, "Período da meta").focus();
  await page.keyboard.press("Enter");
  const popup = page.getByRole("dialog", { name: "Período da meta" });
  await expect(popup.getByRole("grid").first()).toBeVisible();
  // the grid is named for the screen reader, and the days are in it
  await expect(popup.getByRole("grid").first()).toHaveAccessibleName(ANY_NAME);
  const first = popup.locator("button[data-day]:focus");
  await expect(first).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(popup).toBeVisible();
  await expect(popup.getByText(HALF_RANGE_NOTE)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  // Escape closed the calendar only: the form dialog around it stays open
  await expect(page.getByRole("dialog", { name: "Nova meta" })).toBeVisible();
  await expect(datePickerButton(page, "Período da meta")).toBeFocused();
  // closing with only the start marked keeps the period there was
  await expect(datePickerButton(page, "Período da meta")).toHaveAccessibleName(
    "Período da meta, 01/10 a 31/10"
  );
});

test("uma falha ao carregar mostra o erro e deixa tentar novamente", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({
    kind: "net_sales",
    name: "Depois da falha",
    target: "1000.00",
  });
  server.listFailure = { code: "INTERNAL_SERVER_ERROR", status: 500 };
  await openGoals(page, server);

  const alert = page.getByRole("alert");
  // three tries (~1.5 s and ~4 s between them) before the screen says it failed
  await expect(alert).toHaveText(GOALS_READ_FAILED, { timeout: 15_000 });
  await expect(
    page
      .locator("[data-slot=card]")
      .filter({ has: page.getByRole("heading", { level: 3 }) })
  ).toHaveCount(0);

  server.listFailure = null;
  await alert.getByRole("button", { name: "Tentar novamente" }).click();

  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    card(page, "Depois da falha").getByRole("button", { name: EDIT_BUTTON })
  ).toBeVisible();
});

test("durante a leitura das metas a linha do título já traz Nova meta e não muda de altura quando a lista chega", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Lida devagar", target: "1000.00" });
  let release: (() => void) | undefined;
  server.listGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await openGoals(page, server);

  const region = page.getByRole("region", { exact: true, name: "Metas" });
  await expect(region.getByText("Carregando as metas…")).toBeVisible();
  const newButton = page.getByRole("button", { name: "Nova meta" });
  await expect(newButton).toHaveCount(1);
  await expect(newButton).toBeVisible();
  const header = page.locator("[data-title-line]");
  const heightOf = async () => (await header.boundingBox())?.height ?? 0;
  const whileReading = await heightOf();
  expect(whileReading).toBeGreaterThan(0);

  release?.();
  await expect(
    card(page, "Lida devagar").getByRole("button", { name: EDIT_BUTTON })
  ).toBeVisible();
  await expect(newButton).toHaveCount(1);
  expect(await heightOf()).toBe(whileReading);
});

const GOALS_TAB = /^Metas/;

for (const viewport of FORM_VIEWPORTS) {
  test(`Metas a ${viewport.name} px: o título, a aba e o botão Nova meta (na linha do título) ficam no mesmo lugar (até 1 px) lendo, com metas e vazio, e o botão é um só`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(viewport);
    const server = new FakeGoalServer();
    server.seed({ kind: "net_sales", name: "Lida devagar", target: "1000.00" });
    let release: (() => void) | undefined;
    server.listGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openGoals(page, server);
    const region = page.getByRole("region", { exact: true, name: "Metas" });
    const parts = {
      button: page.getByRole("button", { name: "Nova meta" }),
      support: region.getByText("Os números das metas também são estimativas."),
      screenTitle: page.getByRole("heading", {
        exact: true,
        includeHidden: true,
        level: 1,
        name: "Resultado",
      }),
      tab: page.getByRole("tab", { name: GOALS_TAB }),
    };
    const newButtons = page.getByRole("button", { name: "Nova meta" });

    await expect(region.getByText("Carregando as metas…")).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    const reading = await placesOf(parts);

    release?.();
    await expect(
      card(page, "Lida devagar").getByRole("button", { name: EDIT_BUTTON })
    ).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    expectSamePlaces("com metas", reading, await placesOf(parts));

    server.goals.length = 0;
    await page.getByRole("button", { name: "Atualizar metas" }).click();
    await expect(page.getByText("Nenhuma meta ainda")).toBeVisible();
    await expect(newButtons).toHaveCount(1);
    await expect(
      page.getByRole("status").filter({ hasText: "Nenhuma meta ainda" })
    ).not.toContainText("Nova meta");
    expectSamePlaces("vazio", reading, await placesOf(parts));
  });
}

/** Remembers, in the page, whether an alert ever showed: the screen must not pass through the error. */
async function watchAlerts(page: Page) {
  await page.addInitScript(() => {
    const seen = { alert: false };
    (window as unknown as { alertSeen: typeof seen }).alertSeen = seen;
    new MutationObserver(() => {
      if (document.querySelector("[role=alert]")) {
        seen.alert = true;
      }
    }).observe(document, { childList: true, subtree: true });
  });
}

const alertSeen = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { alertSeen: { alert: boolean } }).alertSeen.alert
  );

test("a primeira leitura das metas com 503 repete sozinha e abre sem o aviso", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.seed({ kind: "net_sales", name: "Depois do 503", target: "1000.00" });
  server.listUnavailable = 1;
  await watchAlerts(page);
  await openGoals(page, server);

  await expect(
    card(page, "Depois do 503").getByRole("button", { name: EDIT_BUTTON })
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await alertSeen(page)).toBe(false);
  expect(server.listCalls).toBe(2);
});

test("três 503 seguidos nas metas mostram o erro, depois de duas repetições", async ({
  page,
}) => {
  const server = new FakeGoalServer();
  server.listUnavailable = 3;
  await openGoals(page, server);

  await expect(page.getByRole("alert")).toHaveText(GOALS_UNAVAILABLE, {
    timeout: 15_000,
  });
  expect(server.listCalls).toBe(3);
});

/** The mark of the pace on the bar of a goal, read as the share of the bar it sits at (its center over the track). */
async function markShareOnBar(goal: Locator) {
  return await goal.evaluate((root) => {
    const track = root
      .querySelector<HTMLElement>("[data-slot=progress-track]")
      ?.getBoundingClientRect();
    const mark = root
      .querySelector<HTMLElement>("[data-slot=progress-marker]")
      ?.getBoundingClientRect();
    if (!(track && mark)) {
      return null;
    }
    return {
      center: mark.left + mark.width / 2 - track.left,
      markHeight: mark.height,
      markWidth: mark.width,
      trackHeight: track.height,
      trackWidth: track.width,
    };
  });
}

const SPOKEN_PACE = /esperado/;
const EXPECTED_READS: Record<string, number> = {
  "goal/list": 1,
  "report/dailySales": 1,
  "report/periodSummary": 1,
};

test.describe("o ritmo da meta na barra (no dia 14/10: 13 dos 31 dias do período passaram)", () => {
  const EXPECTED = 13 / 31;

  for (const [target, word] of [
    ["1000.00", "Adiantada"],
    ["1100.00", "No ritmo"],
    ["1400.00", "Atrasada"],
  ] as const) {
    test(`com R$ 450,00 de R$ ${target}: "${word}", escrita, no nome da barra, e o traço onde 13 ÷ 31 manda`, async ({
      page,
    }) => {
      const server = new FakeGoalServer();
      server.seed({ kind: "net_sales", name: "Meta de outubro", target });
      await openGoals(page, server);
      const goal = card(page, "Meta de outubro");
      await expect(goal.locator("[data-pace]")).toContainText(word);
      await expect(goal.getByRole("progressbar")).toHaveAttribute(
        "aria-valuetext",
        new RegExp(`\\. ${word}: o esperado até hoje era 42%\\.$`)
      );
      const mark = goal.locator("[data-slot=progress-marker]");
      await expect(mark).toHaveAttribute("aria-hidden", "true");
      await expect(
        goal.locator("[data-pace] svg[aria-hidden=true]")
      ).toHaveCount(1);
      const place = await markShareOnBar(goal);
      expect(place).not.toBeNull();
      expect(
        Math.abs((place?.center ?? 0) - (place?.trackWidth ?? 0) * EXPECTED)
      ).toBeLessThanOrEqual(1);
      expect(place?.markWidth).toBe(2);
      expect((place?.markHeight ?? 0) - (place?.trackHeight ?? 0)).toBe(4);
      expect(await axeFaults(page, "[data-slot=card]")).toEqual([]);
    });
  }

  test("sem traço nem palavra no primeiro dia do período; a altura do cartão é a mesma com e sem a palavra", async ({
    page,
  }) => {
    const server = new FakeGoalServer();
    server.seed({ kind: "net_sales", name: "Com palavra", target: "1000.00" });
    server.seed({
      kind: "net_sales",
      name: "Primeiro dia",
      startsOn: "2026-10-14",
      target: "1000.00",
    });
    await openGoals(page, server);
    const first = card(page, "Primeiro dia");
    await expect(first.getByRole("progressbar")).toBeVisible();
    await expect(first.locator("[data-slot=progress-marker]")).toHaveCount(0);
    await expect(first.locator("[data-pace]")).toHaveText("");
    await expect(first.getByRole("progressbar")).not.toHaveAttribute(
      "aria-valuetext",
      SPOKEN_PACE
    );
    const withWord = card(page, "Com palavra");
    await expect(withWord.locator("[data-pace]")).toContainText("Adiantada");
    const [a, b] = await Promise.all([
      withWord.boundingBox(),
      first.boundingBox(),
    ]);
    expect(Math.abs((a?.height ?? 0) - (b?.height ?? 0))).toBeLessThan(1);
  });

  test("a 360 px Editar e Mudanças da meta ficam numa fileira só, e o menu do canto fica dentro do cartão, na linha do título", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize({ height: 740, width: 360 });
    const server = new FakeGoalServer();
    server.seed({
      kind: "net_sales",
      name: "Meta de outubro",
      target: "1400.00",
    });
    await openGoals(page, server);
    const goal = card(page, "Meta de outubro");
    const edit = goal.getByRole("button", {
      name: "Editar meta Meta de outubro",
    });
    const history = goal.getByRole("button", { name: "Mudanças da meta" });
    const menu = goal.getByRole("button", {
      name: "Mais ações para Meta de outubro",
    });
    const [box, title, first, second, corner] = await Promise.all([
      goal.boundingBox(),
      goal.getByRole("heading", { name: "Meta de outubro" }).boundingBox(),
      edit.boundingBox(),
      history.boundingBox(),
      menu.boundingBox(),
    ]);
    if (!(box && title && first && second && corner)) {
      throw new Error("o cartão da meta não mediu");
    }
    expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
    expect(first.x).toBeLessThan(second.x);
    expect(
      corner.x + corner.width,
      "o menu do canto não passa da borda do cartão"
    ).toBeLessThanOrEqual(box.x + box.width);
    expect(
      Math.abs(corner.y + corner.height / 2 - (title.y + title.height / 2)),
      "o menu está na linha do título"
    ).toBeLessThanOrEqual(title.height);
  });

  test("abrir a aba não pede nada além do que pedia", async ({ page }) => {
    const server = new FakeGoalServer();
    server.seed({
      kind: "net_sales",
      name: "Meta de outubro",
      target: "1000.00",
    });
    const procedures: string[] = [];
    page.on("request", (request) => {
      const match = rpcPrefix.exec(new URL(request.url()).pathname);
      if (match && request.method() === "POST") {
        procedures.push(new URL(request.url()).pathname.replace(rpcPrefix, ""));
      }
    });
    await openGoals(page, server);
    await expect(card(page, "Meta de outubro")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const counts: Record<string, number> = {};
    for (const name of procedures) {
      counts[name] = (counts[name] ?? 0) + 1;
    }
    expect(counts).toEqual(EXPECTED_READS);
  });
});

test.describe("Meta a 320 px com a letra do navegador em 20 px", () => {
  reflowTest(
    "a palavra do ritmo e o percentual da meta sem corte nem rolagem",
    async ({ page }) => {
      await openReflowViewport(page, { fontPixels: 20, width: 320 });
      const server = new FakeGoalServer();
      server.seed({
        kind: "net_sales",
        name: "Meta de outubro",
        target: "1400.00",
      });
      await openGoals(page, server);
      await expectReflowFont(page, 20);
      const goal = card(page, "Meta de outubro");
      await expect(goal.locator("[data-pace]")).toContainText("Atrasada");
      await expect(goal).toContainText("32,1%");
      await assertNothingClipped(goal);
      await assertNoPageScroll(page);
    }
  );
});
