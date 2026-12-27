import { localDate } from "../calendar";
import { expect, openJourney, testNow, test } from "../fixtures";

const STORE_MENU = /^Loja, conta e ajuda: /;

/**
 * Journey 1: a user with no organization opens one on screen; the database has one, owned by the user, in the zone
 * chosen on the screen. The screen offers the zones of Brazil; Fernando de Noronha is the one that is not the default.
 * The extreme zones (+14 h, −11 h) are covered by the journeys that open the organization by the API.
 */
test("onboarding: abre a loja com nome e fuso, e repetir não duplica", async ({
  browser,
  sql,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "onboarding", {
    organization: false,
  });
  const { page } = journey;
  const zone = "America/Noronha";
  console.log(
    `fuso da loja: ${zone} (data local ${localDate(testNow(), zone)}, UTC ${localDate(testNow(), "UTC")})`
  );

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Abra a sua loja" })
  ).toBeVisible();
  await page.getByLabel("Nome da loja").fill(journey.name);
  await page.getByRole("combobox", { name: "Horário da loja" }).click();
  await page
    .getByRole("option", { name: "Horário de Fernando de Noronha" })
    .click();
  await page.getByRole("button", { name: "Abrir loja" }).click();
  await expect(
    page.getByRole("heading", { name: "Abra a sua loja" })
  ).toBeHidden();
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Vender" }).first()
  ).toBeVisible();
  // the store opens on the Início with the checklist of a store with no sale (AC-22): the next step is the product,
  // with its two ways in the step (no button under the steps)
  const checklist = page.getByRole("region", { name: "Primeiros passos" });
  await expect(checklist).toContainText("Loja criada");
  await expect(
    checklist.getByRole("link", { name: "Cadastrar à mão" })
  ).toHaveAttribute("href", "/products?novo=1");

  const organizations = async () =>
    (
      await sql.query<{
        id: string;
        name: string;
        timezone: string;
        role: string;
        user_id: string;
      }>(
        `SELECT o.id, o.name, o.timezone, m.role, m.user_id
           FROM organizations o JOIN memberships m ON m.organization_id = o.id
          WHERE m.user_id = $1`,
        [journey.user.id]
      )
    ).rows;
  await expect.poll(organizations).toHaveLength(1);
  const [organization] = await organizations();
  expect(organization).toMatchObject({
    name: journey.name,
    role: "owner",
    timezone: zone,
  });

  // the same command again (another tab, a double tap): the same organization, nothing new
  const again = await journey.user.rpc.organization.createInitial({
    name: `${journey.name}-outra`,
    timezone: "Etc/UTC",
  });
  expect(again.created).toBe(false);
  expect(again.organization.id).toBe(organization?.id);
  expect(await organizations()).toHaveLength(1);
  // the zone is accepted by the server's "today" too: a read that needs it answers
  await expect(
    journey.user.rpc.report.periodSummary({
      from: localDate(testNow(), zone),
      organizationId: organization?.id as string,
      to: localDate(testNow(), zone),
    })
  ).resolves.toBeTruthy();
});

/**
 * The first access offers "Sair" with the offline runtime off (this project's build): who signed in with the wrong
 * account sees which one and can leave, and the server no longer knows the session afterwards.
 */
test("onboarding: a conta aparece com o Sair e Sair leva à tela de entrar", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "onboarding-sair", {
    organization: false,
  });
  const { page } = journey;

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Abra a sua loja" })
  ).toBeVisible();
  await expect(
    page.getByText(`Entrou como ${journey.name}@e2e.invalid. Não é você?`)
  ).toBeVisible();
  await page.getByRole("button", { exact: true, name: "Sair" }).click();
  await page.waitForURL("**/entrar**");
  await expect(
    page.getByRole("heading", { level: 1, name: "Entrar" })
  ).toBeVisible();

  await page.goto("/");
  await page.waitForURL("**/entrar**");
});

/**
 * With the offline runtime off nothing of the device is cleared before the session ends, so a sign-out the server
 * refuses must not say that data was erased.
 */
test("onboarding: o Sair que falha, sem runtime, não diz que apagou dados", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(
    browser,
    testInfo,
    "onboarding-sair-falha",
    {
      organization: false,
    }
  );
  const { page } = journey;
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Abra a sua loja" })
  ).toBeVisible();
  await page.route("**/api/auth/sign-out", (route) =>
    route.fulfill({ body: "{}", contentType: "application/json", status: 500 })
  );
  await page.getByRole("button", { exact: true, name: "Sair" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Não foi possível sair. Confira a conexão e tente novamente."
  );
  await expect(page.getByText("apagados")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/");
});

/**
 * With the offline runtime off (this project's build) the menu of the store has "Sair" too: it ends the session and
 * leaves nothing of the person in the tab.
 */
test("onboarding: Sair no menu da loja encerra a sessão", async ({
  browser,
}, testInfo) => {
  const journey = await openJourney(browser, testInfo, "onboarding-sair-menu");
  const { page } = journey;

  await page.goto("/");
  await page.getByRole("button", { name: STORE_MENU }).click();
  await page.getByRole("menuitem", { exact: true, name: "Sair" }).click();
  await page.waitForURL("**/entrar**");
  await expect(
    page.getByRole("heading", { level: 1, name: "Entrar" })
  ).toBeVisible();

  await page.goto("/");
  await page.waitForURL("**/entrar**");
});
