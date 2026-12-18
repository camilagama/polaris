/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { MAX_EXPECTED_SETTLEMENT_DAYS } from "@polaris/domain/sales/payment-profile";
import { emptyIconFaults } from "../e2e-pwa/ui-guardrails/measures";
import {
  expectFormDialogLayout,
  expectKeyboardKeepsMainButton,
  FORM_WIDTHS,
  sizeFor,
} from "./form-dialog-checks";
import {
  productionPolicy,
  serveUnderProductionCsp,
  watchCspViolations,
} from "./csp-fixture";
import { activateByKeyboard, expectFocusRing } from "./focus-ring";
import { serveHealth, serveLabWorker, WORKER_MARK } from "./worker-mark";
import { chooseProfileAction } from "./payment-profile-actions";

/**
 * The payment profiles screen on the components of src/ui (v5.1):
 * - in the lab of the offline screens: every control opens and changes state under the production
 *   Content-Security-Policy with zero violations, in the light and in the dark theme, and at 320 px nothing goes
 *   past the window;
 * - in the real route, with the API answered by the test: a list that could not be read (never shown as empty),
 *   the name that is required, the focus after adding and removing a rule, a profile created, archived and
 *   restored with the result said and focused, and an old refusal taken away when the person fixes the form (U-56).
 */
const SETTLEMENT_MAX_TEXT = `O prazo não pode passar de ${MAX_EXPECTED_SETTLEMENT_DAYS.toLocaleString("pt-BR")} dias.`;
const DARK = /\bdark\b/;
const NOT_DARK = /^(?!.*\bdark\b).*$/;
const THEMES = [
  { dark: false, name: "claro", stored: "claro" },
  { dark: true, name: "escuro", stored: "escuro" },
] as const;

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
const unavailable = rpc(
  {
    code: "SERVICE_UNAVAILABLE",
    data: undefined,
    defined: false,
    message: "Unavailable",
    status: 503,
  },
  503
);
const serverBusy = rpc(
  {
    code: "SERVICE_UNAVAILABLE",
    data: { reason: "server_busy" },
    defined: false,
    message: "Unavailable",
    status: 503,
  },
  503
);
const CUT_SAVE_DOUBT = /^O Polaris está ocupado\. .*Fechar e conferir/;
const badRequest = rpc(
  {
    code: "BAD_REQUEST",
    data: undefined,
    defined: true,
    message: "BAD_REQUEST",
    status: 400,
  },
  400
);

const NOW = new Date("2026-10-02T12:00:00-03:00");
const DAY = 86_400_000;
const CREATED_AT = new Date(NOW.getTime() - DAY).toISOString();
const ARCHIVED_AT = NOW.toISOString();

const fee = (mode: string, percentage: string | null) => ({
  fixedAmount: null,
  mode,
  percentage,
});
const profile = (n: number, name: string, status = "active") => ({
  archivedAt: status === "archived" ? ARCHIVED_AT : null,
  createdAt: CREATED_AT,
  id: `0199c2d0-0000-7000-8000-0000000000c${n}`,
  name,
  organizationId: ORGANIZATION.id,
  rules: [
    {
      anticipationFee: fee("unknown", null),
      expectedSettlementDays: 30,
      id: `rule-${n}`,
      installmentPlan: "merchant",
      installments: 3,
      method: "credit_card",
      processingFee: fee("percentage", "3.000000"),
    },
  ],
  status,
  updatedAt: CREATED_AT,
  version: 1,
});
const MACHINE = profile(1, "Maquininha da loja");
const OLD_LINK = profile(2, "Link antigo", "archived");

/** The title of the screen (the h1 of the lab, the h2 of the tab of Configurações in the shell). */
const title = (page: Page) =>
  page.getByRole("heading", {
    exact: true,
    name: "Formas de receber",
  });

// ---- the lab: the same screen without the shell ---------------------------------------------------------------

async function openLab(page: Page, stored = "claro") {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((theme) => {
    window.localStorage.setItem("polaris-tema", theme);
  }, stored);
  await page.route("**/rpc/paymentProfile/list", (route) =>
    route.fulfill(rpc({ profiles: [MACHINE, OLD_LINK] }))
  );
  await serveLabWorker(page);
  await page.goto("/offline-screens-lab?screen=payment-profiles");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(title(page)).toBeVisible();
  await expect(page.getByText("Maquininha da loja")).toBeVisible();
}

async function chooseOption(
  page: Page,
  trigger: ReturnType<Page["locator"]>,
  option: string
) {
  await trigger.click();
  await page.getByRole("option", { exact: true, name: option }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

async function useEveryControl(page: Page) {
  // the list: the archived profiles are shown on request, with their own button
  await expect(page.getByText("Link antigo")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
  await expect(page.getByText("Link antigo")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Restaurar forma de receber Link antigo" })
  ).toBeVisible();

  // the edit of a profile: the form comes filled, with the cursor in the name
  await chooseProfileAction(page, "Editar", "Maquininha da loja");
  await expect(page.getByLabel("Nome da forma de receber")).toHaveValue(
    "Maquininha da loja"
  );
  await expect(page.getByLabel("Nome da forma de receber")).toBeFocused();
  await expect(page.getByLabel("Número de parcelas")).toHaveValue("3");

  // the choices: method, the person responsible for the installments and both fees
  const method = page.getByRole("combobox", { exact: true, name: "Método" });
  await chooseOption(page, method, "Pix");
  // a Pix rule has no installments
  await expect(page.getByLabel("Número de parcelas")).toHaveCount(0);
  await chooseOption(page, method, "Cartão de crédito");
  await chooseOption(
    page,
    page.getByRole("combobox", { name: "Quem parcela" }),
    "Emissor (banco)"
  );
  const mode = page.getByRole("combobox", { name: "Tipo de taxa" });
  await chooseOption(page, mode.nth(1), "Fixo e percentual");
  await page.getByLabel("Valor fixo por pagamento").fill("0,50");
  await expect(page.getByLabel("Valor fixo por pagamento")).toHaveValue("0,50");

  // a second rule: the cursor goes to its method; removing it takes the cursor to "Adicionar regra"
  await page.getByRole("button", { name: "Adicionar regra" }).click();
  await expect(
    page.getByRole("combobox", { exact: true, name: "Método" }).nth(1)
  ).toBeFocused();
  const addRule = page.getByRole("button", { name: "Adicionar regra" });
  const [ruleBox, rowBox] = await Promise.all([
    page.getByRole("group", { name: "Regra 2" }).boundingBox(),
    addRule.boundingBox(),
  ]);
  expect(rowBox?.y ?? 0).toBeGreaterThanOrEqual(
    (ruleBox?.y ?? 0) + (ruleBox?.height ?? 0)
  );
  expect(rowBox?.width ?? 0).toBeGreaterThanOrEqual((ruleBox?.width ?? 0) - 1);
  await page.getByRole("button", { name: "Remover regra 2" }).click();
  await expect(addRule).toBeFocused();

  // cancelling the edit, after the question about what was typed, gives the focus back to the "…" button of the profile
  await page.getByRole("button", { exact: true, name: "Cancelar" }).click();
  await expect(page.getByText("Descartar o que você preencheu?")).toBeVisible();
  await page.getByRole("button", { exact: true, name: "Descartar" }).click();
  await expect(
    page.getByRole("button", { name: "Mais ações para Maquininha da loja" })
  ).toBeFocused();
}

/**
 * The two projects of the config differ by the pointer and the viewport only, and the CI job that runs them has a
 * limit of 30 minutes: what is about the policy of the page or sets its own width runs once, on the desktop one.
 */
const onlyDesktop = (projectName: string) =>
  test.skip(
    projectName.includes("mobile"),
    "same page, set by the test itself"
  );

for (const theme of THEMES) {
  test(`tema ${theme.name}: Formas de receber abre e cada controle muda de estado sob a CSP de produção sem nenhuma violação`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    expect(productionPolicy).toContain("style-src 'self'");
    expect(productionPolicy).not.toContain("unsafe-inline");
    await serveUnderProductionCsp(page);
    const csp = await watchCspViolations(page);
    await openLab(page, theme.stored);
    await expect(page.locator("html")).toHaveClass(
      theme.dark ? DARK : NOT_DARK
    );
    await useEveryControl(page);
    expect(csp.violations()).toEqual([]);
  });
}

/** No box of the screen ends beyond the right edge of the window (the page may hide it, so boxes are measured). */
async function expectNoSidewaysScroll(page: Page) {
  const found = await page.evaluate(() => {
    const root = [...document.querySelectorAll("h1, h2")]
      .find((heading) => heading.textContent === "Formas de receber")
      // the root of the screen: the header with the title is its first child
      ?.closest("header")?.parentElement;
    const limit = window.innerWidth + 0.5;
    // the form is a dialog, in a portal outside the root of the screen: measured too when it is open
    const dialogs = [...document.querySelectorAll("[role=dialog]")];
    const inside = [root, ...dialogs].flatMap((box) => [
      ...(box?.querySelectorAll("*") ?? []),
    ]);
    const boxes = inside.map((element) => ({
      right: element.getBoundingClientRect().right,
      text: (element.textContent ?? "").trim().slice(0, 40),
    }));
    return {
      measured: boxes.length,
      past: boxes.filter((box) => box.right > limit),
    };
  });
  // nothing passes vacuously: the screen is there and was measured
  expect(found.measured).toBeGreaterThan(30);
  expect(found.past).toEqual([]);
}

/** Runs the clock and then sends one call of its own: it reaches the route after any resend the run let go. */
async function runClockFor(page: Page, milliseconds: number) {
  await page.clock.runFor(milliseconds);
  await page.evaluate(() => fetch("/rpc/settle").catch(() => undefined));
}

test("a 320 px nada transborda: a lista, a edição com as duas taxas e os erros nos campos", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await page.setViewportSize({ height: 740, width: 320 });
  await openLab(page);
  await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
  await expectNoSidewaysScroll(page);

  await chooseProfileAction(page, "Editar", "Maquininha da loja");
  const mode = page.getByRole("combobox", { name: "Tipo de taxa" });
  await chooseOption(page, mode.first(), "Fixo e percentual");
  await chooseOption(page, mode.nth(1), "Fixo e percentual");
  await page.getByLabel("Nome da forma de receber").fill("");
  await page.getByLabel("Porcentagem sobre a venda").first().fill("150");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(
    page.getByText("Informe o nome da forma de receber.")
  ).toBeVisible();
  await expect(
    page.getByText("Informe o valor fixo, por exemplo 0,50.").first()
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
});

// ---- the real route, with the API answered here ---------------------------------------------------------------

interface ServerOptions {
  /** One answer per call of `paymentProfile/list`, in order; the last one repeats. */
  lists: ReadonlyArray<(route: Route) => Promise<void>>;
  others?: Record<string, (route: Route) => Promise<void>>;
}

async function openServerScreen(page: Page, { lists, others }: ServerOptions) {
  let calls = 0;
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
    }
    if (procedure === "paymentProfile/list") {
      const answer = lists[Math.min(calls, lists.length - 1)];
      calls += 1;
      return answer ? answer(route) : route.abort("internetdisconnected");
    }
    const handler = others?.[procedure];
    return handler ? handler(route) : route.abort("internetdisconnected");
  });
  await page.goto("/payment-profiles");
  await expect(title(page)).toBeVisible();
}

const answer = (profiles: unknown[]) => (route: Route) =>
  route.fulfill(rpc({ profiles }));

test("a lista que não carrega diz o motivo, oferece 'Tentar novamente' e nunca aparece como vazia", async ({
  page,
}) => {
  await openServerScreen(page, {
    // the read tries twice more by itself (~1.5 s and ~4 s): only the third 503 reaches the screen
    lists: [
      (route) => route.fulfill(unavailable),
      (route) => route.fulfill(unavailable),
      (route) => route.fulfill(unavailable),
      answer([MACHINE]),
    ],
  });
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible({ timeout: 15_000 });
  // an error is not an empty list
  await expect(
    page.getByText("Nenhuma forma de receber cadastrada")
  ).toHaveCount(0);
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("Maquininha da loja")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("sem perfil a tela diz que nenhum foi cadastrado; só com arquivados diz que nenhum está ativo", async ({
  page,
}) => {
  await openServerScreen(page, { lists: [answer([])] });
  await expect(
    page.getByText("Nenhuma forma de receber cadastrada")
  ).toBeVisible();
  expect(await emptyIconFaults(page, 1)).toEqual([]);

  await page.unroute("**/rpc/**");
  await openServerScreen(page, { lists: [answer([OLD_LINK])] });
  await expect(page.getByText("Nenhuma forma de receber ativa")).toBeVisible();
  await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
  await expect(page.getByText("Link antigo")).toBeVisible();
});

test("nome vazio é dito no campo, com o cursor nele, e nada vai ao servidor", async ({
  page,
}) => {
  let creates = 0;
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "paymentProfile/create": (route) => {
        creates += 1;
        return route.fulfill(rpc(MACHINE));
      },
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  const name = page.getByLabel("Nome da forma de receber");
  await expect(
    page.getByText("Informe o nome da forma de receber.")
  ).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(creates).toBe(0);
});

test("o crédito pede parcelas inteiras, o prazo só aceita dias inteiros e o valor fixo não fica em branco", async ({
  page,
}) => {
  await openServerScreen(page, { lists: [answer([])] });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  await chooseOption(
    page,
    page.getByRole("combobox", { exact: true, name: "Método" }),
    "Cartão de crédito"
  );
  await page.getByLabel("Número de parcelas").fill("0");
  await page.getByLabel("Cai na conta em quantos dias").fill("1,5");
  await chooseOption(
    page,
    page.getByRole("combobox", { name: "Tipo de taxa" }).first(),
    "Valor fixo"
  );
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  await expect(
    page.getByText("Informe o número de parcelas: 1 ou mais, sem vírgula.")
  ).toBeVisible();
  await expect(
    page.getByText(
      "Informe os dias de prazo: 0 ou mais, sem vírgula. Ou deixe em branco."
    )
  ).toBeVisible();
  await expect(
    page.getByText("Informe o valor fixo, por exemplo 0,50.")
  ).toBeVisible();
  // the first problem of the form takes the cursor
  await expect(page.getByLabel("Número de parcelas")).toBeFocused();
});

test("o prazo acima do teto é recusado no campo da regra e não vai ao servidor; no teto, salva", async ({
  page,
}) => {
  expect(
    MAX_EXPECTED_SETTLEMENT_DAYS,
    "o teto do prazo de recebimento mudou: mude este teste e MAX_EXPECTED_SETTLEMENT_DAYS (packages/domain/src/sales/payment-profile.ts) juntos"
  ).toBe(3650);
  const sent: { json?: { rules?: { expectedSettlementDays?: number }[] } }[] =
    [];
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "paymentProfile/create": (route) => {
        sent.push(route.request().postDataJSON());
        return route.fulfill(rpc(MACHINE));
      },
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  const days = page.getByLabel("Cai na conta em quantos dias");
  await days.fill(String(MAX_EXPECTED_SETTLEMENT_DAYS + 1));
  await page.getByRole("button", { name: "Criar forma de receber" }).click();

  await expect(page.getByText(SETTLEMENT_MAX_TEXT)).toBeVisible();
  await expect(days).toHaveAttribute("aria-invalid", "true");
  const describedBy = (await days.getAttribute("aria-describedby")) ?? "";
  await expect(
    page
      .locator(
        describedBy
          .split(" ")
          .map((id) => `[id="${id}"]`)
          .join(",")
      )
      .filter({ hasText: SETTLEMENT_MAX_TEXT })
  ).toBeVisible();
  await expect(days).toBeFocused();
  expect(sent).toHaveLength(0);

  await days.fill(String(MAX_EXPECTED_SETTLEMENT_DAYS));
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toHaveLength(1);
  expect(sent[0]?.json?.rules?.[0]?.expectedSettlementDays).toBe(
    MAX_EXPECTED_SETTLEMENT_DAYS
  );
});

test("um perfil criado fecha o formulário, é dito no alto, com o foco, e a lista não volta a 'Carregando'", async ({
  page,
}) => {
  let created = false;
  await openServerScreen(page, {
    lists: [
      (route) => route.fulfill(rpc({ profiles: created ? [MACHINE] : [] })),
    ],
    others: {
      "paymentProfile/create": (route) => {
        created = true;
        return route.fulfill(rpc(MACHINE));
      },
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha da loja");
  await activateByKeyboard(
    page,
    page.getByRole("button", { name: "Criar forma de receber" })
  );
  const notice = page.getByText(
    "Forma de receber “Maquininha da loja” criada."
  );
  await expect(notice).toBeVisible();
  // the region of the notice takes the focus, and the keyboard sees it
  await expectFocusRing(notice.locator("xpath=ancestor::div[@tabindex='-1']"));
  await expect(page.getByText("Maquininha da loja").last()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // the next one starts empty
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await expect(page.getByLabel("Nome da forma de receber")).toHaveValue("");
});

for (const width of FORM_WIDTHS) {
  test(`Perfis a ${width} px: o formulário abre, cancela e salva na tela inteira do celular ou no diálogo central`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    await page.setViewportSize(sizeFor(width));
    let creates = 0;
    await openServerScreen(page, {
      lists: [answer([])],
      others: {
        "paymentProfile/create": (route) => {
          creates += 1;
          return route.fulfill(rpc(MACHINE));
        },
      },
    });
    const openForm = page.getByRole("button", {
      name: "Nova forma de receber",
    });
    await openForm.click();
    const dialog = page.getByRole("dialog", { name: "Nova forma de receber" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Nome da forma de receber")).toBeFocused();
    await expectFormDialogLayout(dialog, width);

    await dialog
      .getByLabel("Nome da forma de receber")
      .fill("Maquininha da loja");
    if (width < 760) {
      await expectKeyboardKeepsMainButton(
        page,
        dialog,
        dialog.getByRole("button", { name: "Criar forma de receber" })
      );
    }

    // Esc guarda o rascunho (só em memória): o formulário fecha, o foco volta e o mesmo formulário o traz de volta
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    await openForm.click();
    await expect(dialog.getByLabel("Nome da forma de receber")).toHaveValue(
      "Maquininha da loja"
    );

    await dialog.getByRole("button", { exact: true, name: "Cancelar" }).click();
    await dialog
      .getByRole("button", { exact: true, name: "Descartar" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openForm).toBeFocused();
    expect(creates).toBe(0);

    await openForm.click();
    await expect(dialog.getByLabel("Nome da forma de receber")).toHaveValue("");
    await dialog
      .getByLabel("Nome da forma de receber")
      .fill("Maquininha da loja");
    await dialog
      .getByRole("button", { name: "Criar forma de receber" })
      .click();
    await expect(
      page.getByText("Forma de receber “Maquininha da loja” criada.")
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(creates).toBe(1);
  });
}

for (const width of FORM_WIDTHS) {
  test(`a ${width} px a caixa "Incluir arquivados" fica na borda esquerda da lista que filtra`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    await page.setViewportSize(sizeFor(width));
    await openServerScreen(page, { lists: [answer([MACHINE])] });

    const checkbox = page.getByRole("checkbox", { name: "Incluir arquivados" });
    const frame = page
      .locator("div.grid.gap-4")
      .filter({ has: checkbox })
      .last();
    const [box, list, firstRow] = await Promise.all([
      checkbox.boundingBox(),
      frame.boundingBox(),
      page.locator("[data-profile-id]").first().boundingBox(),
    ]);
    if (!(box && list && firstRow)) {
      throw new Error("the checkbox, the list or its first row has no box");
    }
    expect(box.x - list.x).toBeLessThan(8);
    expect(box.x + box.width).toBeLessThan(list.x + list.width / 2);
    expect(Math.abs(box.x - firstRow.x)).toBeLessThan(8);
  });
}

const LONG_NAME =
  "qa-perfil-taxa-alta (teste QA com um nome comprido que ocupa mais de uma linha, nao e seed)";
const BADGE_TO_ACTION_MIN_GAP = 12;

for (const state of [
  { action: "Mais ações para", badge: "Ativo", status: "active" },
  {
    action: "Restaurar forma de receber",
    badge: "Arquivado",
    status: "archived",
  },
] as const) {
  test(`a 760 px, com o nome em mais de uma linha, a etiqueta ${state.badge} fica ao menos ${BADGE_TO_ACTION_MIN_GAP} px antes do controle da ponta`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    await page.setViewportSize({ height: 800, width: 760 });
    await openServerScreen(page, {
      lists: [answer([profile(7, LONG_NAME, state.status)])],
    });

    if (state.status === "archived") {
      await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
    }
    const row = page.locator("[data-profile-id]").first();
    const name = row.getByText(LONG_NAME, { exact: true });
    const badge = row.getByText(state.badge, { exact: true });
    const action = row.getByRole("button", {
      name: new RegExp(`^${state.action}`),
    });
    const [nameBox, badgeBox, actionBox] = await Promise.all([
      name.boundingBox(),
      badge.boundingBox(),
      action.boundingBox(),
    ]);
    if (!(nameBox && badgeBox && actionBox)) {
      throw new Error("the name, the badge or the action has no box");
    }
    const lineHeight = await name.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).lineHeight)
    );
    expect(nameBox.height).toBeGreaterThan(lineHeight * 1.5);
    expect(actionBox.x - (badgeBox.x + badgeBox.width)).toBeGreaterThanOrEqual(
      BADGE_TO_ACTION_MIN_GAP
    );
  });
}

function boxOf(locator: ReturnType<Page["locator"]>) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element);
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--muted)";
    document.body.append(probe);
    const muted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      background: style.backgroundColor,
      borders: [
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ],
      muted,
    };
  });
}

for (const theme of THEMES) {
  test(`tema ${theme.name}: a regra é uma linha da lista, sem cartão aninhado, e o bloco da taxa não tem borda e usa o fundo --muted`, async ({
    page,
  }) => {
    await page.addInitScript((stored) => {
      window.localStorage.setItem("polaris-tema", stored);
    }, theme.stored);
    await openServerScreen(page, { lists: [answer([MACHINE])] });

    await expect(page.locator('[data-slot="inset-block"]')).toHaveCount(0);
    const rule = await boxOf(page.locator("ul ul > li").first());
    expect(rule.borders).toEqual(["0px", "0px", "0px", "0px"]);
    expect(rule.background).toBe("rgba(0, 0, 0, 0)");

    await chooseProfileAction(page, "Editar", "Maquininha da loja");
    const feeBlock = await boxOf(
      page.getByRole("group", { name: "Taxa de processamento" })
    );
    expect(feeBlock.borders).toEqual(["0px", "0px", "0px", "0px"]);
    expect(feeBlock.background).toBe(feeBlock.muted);
  });
}

test("arquivar e restaurar dizem o resultado e a lista acompanha", async ({
  page,
}) => {
  let archived = false;
  await openServerScreen(page, {
    lists: [
      (route) =>
        route.fulfill(
          rpc({
            profiles: [archived ? { ...MACHINE, status: "archived" } : MACHINE],
          })
        ),
    ],
    others: {
      "paymentProfile/archive": (route) => {
        archived = true;
        return route.fulfill(rpc({ ...MACHINE, status: "archived" }));
      },
    },
  });
  await chooseProfileAction(page, "Arquivar", "Maquininha da loja");
  await expect(
    page.getByText("Forma de receber “Maquininha da loja” arquivada.")
  ).toBeVisible();
  await expect(page.getByText("Nenhuma forma de receber ativa")).toBeVisible();
  await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
  await expect(
    page.getByRole("button", {
      name: "Restaurar forma de receber Maquininha da loja",
    })
  ).toBeVisible();
});

test("salvar com o 503 server_busy diz que pode ter sido salvo, oferece só 'Fechar e conferir' e não repete sozinho", async ({
  page,
}) => {
  await page.clock.install();
  let creates = 0;
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "paymentProfile/create": (route) => {
        creates += 1;
        return route.fulfill(serverBusy);
      },
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  await expect(
    page.getByText(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    )
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Fechar e conferir" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await runClockFor(page, 6000);
  expect(creates).toBe(1);
});

test("salvar que o servidor cortou, com o prefixo 'O Polaris está ocupado.', também oferece 'Fechar e conferir'", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "paymentProfile/create": (route) =>
        route.fulfill({
          body: "<html><body>Worker exceeded resource limits</body></html>",
          contentType: "text/html",
          headers: { "cf-ray": "8d1e2f3a4b5c6d7e-GRU" },
          status: 503,
        }),
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  await expect(page.getByText(CUT_SAVE_DOUBT)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Fechar e conferir" })
  ).toBeVisible();
});

test("arquivar com o 503 server_busy diz que pode ter sido salvo, lê a lista de novo e não repete sozinho", async ({
  page,
}) => {
  await page.clock.install();
  let archives = 0;
  let lists = 0;
  await openServerScreen(page, {
    lists: [
      (route) => {
        lists += 1;
        return route.fulfill(rpc({ profiles: [MACHINE] }));
      },
    ],
    others: {
      "paymentProfile/archive": (route) => {
        archives += 1;
        return route.fulfill(serverBusy);
      },
    },
  });
  await chooseProfileAction(page, "Arquivar", "Maquininha da loja");
  await expect(
    page.getByText(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    )
  ).toBeVisible();
  await expect.poll(() => lists).toBeGreaterThan(1);
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await runClockFor(page, 6000);
  expect(archives).toBe(1);
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await expect(
    page.getByRole("button", { name: "Fechar e conferir" })
  ).toHaveCount(0);
});

test("restaurar com o 503 sem motivo diz que pode ter sido salvo, lê a lista de novo e não repete sozinho", async ({
  page,
}) => {
  await page.clock.install();
  let restores = 0;
  let lists = 0;
  await openServerScreen(page, {
    lists: [
      (route) => {
        lists += 1;
        return route.fulfill(
          rpc({ profiles: [{ ...MACHINE, status: "archived" }] })
        );
      },
    ],
    others: {
      "paymentProfile/restore": (route) => {
        restores += 1;
        return route.fulfill(unavailable);
      },
    },
  });
  await page.getByRole("checkbox", { name: "Incluir arquivados" }).check();
  await page
    .getByRole("button", {
      name: "Restaurar forma de receber Maquininha da loja",
    })
    .click();
  await expect(
    page.getByText(
      "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
    )
  ).toBeVisible();
  await expect.poll(() => lists).toBeGreaterThan(1);
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  await runClockFor(page, 6000);
  expect(restores).toBe(1);
});

test("a recusa do servidor sai da tela quando a pessoa mexe no formulário (U-56)", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([])],
    others: { "paymentProfile/create": (route) => route.fulfill(badRequest) },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  const refused = page.getByRole("alert").filter({
    hasText: "Revise o método, as parcelas, o prazo e os valores das taxas.",
  });
  await expect(refused).toBeVisible();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha 2");
  await expect(refused).toHaveCount(0);
});

test("duas regras para o mesmo método são recusadas antes de enviar", async ({
  page,
}) => {
  let creates = 0;
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "paymentProfile/create": (route) => {
        creates += 1;
        return route.fulfill(rpc(MACHINE));
      },
    },
  });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  await page.getByLabel("Nome da forma de receber").fill("Maquininha");
  await page.getByRole("button", { name: "Adicionar regra" }).click();
  await page.getByRole("button", { name: "Criar forma de receber" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Remova regras repetidas" })
  ).toBeVisible();
  expect(creates).toBe(0);
});

test("o valor fixo aparece com vírgula na lista e no campo, e vai ao servidor com ponto; o prazo de 1 dia fica no singular", async ({
  page,
}) => {
  const pix = {
    ...MACHINE,
    rules: [
      {
        anticipationFee: fee("none", null),
        expectedSettlementDays: 1,
        id: "rule-pix",
        installmentPlan: null,
        installments: null,
        method: "pix",
        processingFee: { fixedAmount: "0.50", mode: "fixed", percentage: null },
      },
      {
        anticipationFee: fee("none", null),
        expectedSettlementDays: null,
        id: "rule-cash",
        installmentPlan: null,
        installments: null,
        method: "cash",
        processingFee: fee("none", null),
      },
    ],
  };
  let sent: {
    json?: { rules?: { processingFee?: { fixedAmount?: string } }[] };
  } = {};
  await openServerScreen(page, {
    lists: [answer([pix])],
    others: {
      "paymentProfile/update": (route) => {
        sent = route.request().postDataJSON();
        return route.fulfill(rpc(pix));
      },
    },
  });
  const row = page.locator("li[data-profile-id]");
  await expect(row).toContainText("R$ 0,50");
  await expect(row).not.toContainText("0.50");
  await expect(row).toContainText("1 dia");
  await expect(row).not.toContainText("1 dias");
  // the rule with no settlement said so
  await expect(row).toContainText("não informado");

  await chooseProfileAction(page, "Editar", "Maquininha da loja");
  await expect(page.getByLabel("Valor fixo por pagamento")).toHaveValue("0,50");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect
    .poll(() => sent.json?.rules?.[0]?.processingFee?.fixedAmount)
    .toBe("0.50");
});

for (const width of [760, 1280]) {
  test(`a ${width} px a porcentagem da taxa vem e fica com vírgula no campo, cabe na caixa e vai ao servidor com ponto`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    await page.setViewportSize({ height: 800, width });
    const card = {
      ...MACHINE,
      rules: [
        {
          ...MACHINE.rules[0],
          processingFee: fee("percentage", "12.500000"),
        },
      ],
    };
    let sent: {
      json?: { rules?: { processingFee?: { percentage?: string } }[] };
    } = {};
    await openServerScreen(page, {
      lists: [answer([card])],
      others: {
        "paymentProfile/update": (route) => {
          sent = route.request().postDataJSON();
          return route.fulfill(rpc(card));
        },
      },
    });
    await expect(page.locator("li[data-profile-id]")).toContainText("12,5%");

    await chooseProfileAction(page, "Editar", "Maquininha da loja");
    const dialog = page.getByRole("dialog", {
      name: "Editar forma de receber",
    });
    const percentage = dialog
      .getByRole("group", { name: "Taxa de processamento" })
      .getByLabel("Porcentagem sobre a venda");
    await expect(percentage).toHaveValue("12,5");
    const box = await percentage.boundingBox();
    const dialogBox = await dialog.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(48);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
      (dialogBox?.x ?? 0) + (dialogBox?.width ?? 0)
    );

    await percentage.fill("2,5");
    await expect(percentage).toHaveValue("2,5");
    await percentage.fill("");
    await percentage.pressSequentially("2,5");
    await expect(percentage).toHaveValue("2,5");
    await dialog.getByRole("button", { name: "Salvar alterações" }).click();
    await expect
      .poll(() => sent.json?.rules?.[0]?.processingFee?.percentage)
      .toBe("2.5");
  });
}

test("a porcentagem digitada com ponto segue aceita e a que vem do servidor salva sem mudar a taxa", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  const card = {
    ...MACHINE,
    rules: [
      {
        ...MACHINE.rules[0],
        processingFee: fee("percentage", "12.500000"),
      },
    ],
  };
  const sent: string[] = [];
  await openServerScreen(page, {
    lists: [answer([card])],
    others: {
      "paymentProfile/update": (route) => {
        const body = route.request().postDataJSON() as {
          json?: { rules?: { processingFee?: { percentage?: string } }[] };
        };
        sent.push(body.json?.rules?.[0]?.processingFee?.percentage ?? "");
        return route.fulfill(rpc(card));
      },
    },
  });
  await chooseProfileAction(page, "Editar", "Maquininha da loja");
  const dialog = page.getByRole("dialog", { name: "Editar forma de receber" });
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(Number(sent[0])).toBe(12.5);
  await chooseProfileAction(page, "Editar", "Maquininha da loja");
  const percentage = dialog
    .getByRole("group", { name: "Taxa de processamento" })
    .getByLabel("Porcentagem sobre a venda");
  await percentage.fill("2.5");
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toBe("2.5");
});

test("Regra 1 pesa 500, o peso do rótulo do campo", async ({ page }) => {
  await openServerScreen(page, { lists: [answer([])] });
  await page.getByRole("button", { name: "Nova forma de receber" }).click();
  const weightOf = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate((element) => getComputedStyle(element).fontWeight);
  const rule = page.getByRole("group", { name: "Regra 1" });
  await expect(rule).toBeVisible();
  expect(await weightOf(rule.locator("> legend"))).toBe("500");
  expect(
    await weightOf(
      page.locator("label", { hasText: "Nome da forma de receber" })
    )
  ).toBe("500");
});

const TAB_ROW_GAP = 16;

const measureUnderTabs = (page: Page) =>
  page.evaluate(() => {
    const tabs = document.querySelector('[role="tablist"]');
    const row = document
      .querySelector("#payment-archived")
      ?.closest("div.justify-between");
    const heading = [...document.querySelectorAll("h1, h2")].find(
      (element) => element.textContent === "Formas de receber"
    );
    return {
      gap:
        row && tabs
          ? Math.round(
              row.getBoundingClientRect().top -
                tabs.getBoundingClientRect().bottom
            )
          : null,
      headingHeight: Math.round(heading?.getBoundingClientRect().height ?? 0),
    };
  });

for (const width of [1280, 760]) {
  for (const theme of THEMES) {
    test(`a ${width} px, tema ${theme.name}: a linha de Incluir arquivados fica a 16 px do traço das abas e o título segue para o leitor de tela`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "chromium-desktop",
        "a largura é a do teste"
      );
      await page.setViewportSize({ height: 800, width });
      await page.addInitScript((stored) => {
        window.localStorage.setItem("polaris-tema", stored);
      }, theme.stored);
      await openServerScreen(page, { lists: [answer([MACHINE, OLD_LINK])] });
      await expect(page.locator("html")).toHaveClass(
        theme.dark ? DARK : NOT_DARK
      );
      await expect(page.getByRole("tablist")).toBeVisible();
      await expect(title(page)).toBeAttached();
      await expect(
        page.getByRole("checkbox", { name: "Incluir arquivados" })
      ).toBeVisible();
      const measured = await measureUnderTabs(page);
      expect(measured.gap).toBe(TAB_ROW_GAP);
      expect(measured.headingHeight).toBeLessThanOrEqual(1);
    });
  }
}

test("a 360 px o título fica à vista com Nova forma de receber e a linha de Incluir arquivados vem abaixo", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "a largura é a do teste"
  );
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, { lists: [answer([MACHINE, OLD_LINK])] });
  await expect(title(page)).toBeVisible();
  const newButton = page.getByRole("button", { name: "Nova forma de receber" });
  await expect(newButton).toBeVisible();
  const titleBox = await title(page).boundingBox();
  const rowBox = await page
    .getByRole("checkbox", { name: "Incluir arquivados" })
    .boundingBox();
  expect(titleBox?.height).toBeGreaterThan(8);
  expect(rowBox?.y).toBeGreaterThan(titleBox?.y ?? Number.POSITIVE_INFINITY);
});
