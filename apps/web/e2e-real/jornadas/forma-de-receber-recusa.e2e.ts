import type { Page } from "@playwright/test";
import { extremeTimeZone, localDate } from "../calendar";
import { expect, openJourney, testNow, test } from "../fixtures";
import { numericCents, percentOfCents } from "../oracle";
import { choose, confirmSale, fillSale, termValue } from "../pages/venda";
import { seedProduct, seedStock } from "../seed";

const PROFILE = "Maquininha da recusa";
const SHIRT = /Camiseta lisa/;
const SALE_CENTS = 10_000;
const FIRST_PERCENT = "3,5";
const SECOND_PERCENT = "4,2";
const UNITS = 5;

const ARCHIVED_REFUSAL =
  "A forma de receber escolhida foi arquivada. Atualize as formas de receber e escolha outra ou “Não informar”.";
const EDITED_REFUSAL =
  "A forma de receber foi editada depois que você a escolheu. Atualize as formas de receber e revise a prévia de taxas e prazo antes de confirmar.";

type Sql = Parameters<Parameters<typeof test>[2]>[0]["sql"];

async function stored(sql: Sql, organizationId: string, variantId: string) {
  const { rows } = await sql.query<{
    balance: number;
    movements: number;
    payments: number;
    sales: number;
  }>(
    `SELECT (SELECT quantity FROM inventory_balances WHERE variant_id = $2) AS balance,
            (SELECT count(*)::int FROM stock_movements WHERE variant_id = $2) AS movements,
            (SELECT count(*)::int FROM sale_payments WHERE organization_id = $1) AS payments,
            (SELECT count(*)::int FROM sales WHERE organization_id = $1) AS sales`,
    [organizationId, variantId]
  );
  return rows[0];
}

async function storedPayments(sql: Sql, organizationId: string) {
  return (
    await sql.query<{
      amount: string;
      fee: string | null;
      fee_percentage: string | null;
      method: string;
      profile_id: string | null;
      profile_version: number | null;
    }>(
      `SELECT method, amount::text AS amount, payment_profile_id AS profile_id,
              payment_profile_version_snapshot AS profile_version,
              processing_fee_percentage_snapshot::text AS fee_percentage,
              processing_fee_amount_snapshot::text AS fee
         FROM sale_payments WHERE organization_id = $1 ORDER BY position`,
      [organizationId]
    )
  ).rows.map((row) => ({
    amount: numericCents(row.amount),
    fee: row.fee === null ? null : numericCents(row.fee),
    feePercentage:
      row.fee_percentage === null ? null : Number(row.fee_percentage),
    method: row.method,
    profileId: row.profile_id,
    profileVersion: row.profile_version,
  }));
}

async function openSaleWithProfile(page: Page) {
  await page.goto("/sales");
  await fillSale(
    page,
    [
      {
        charged: "100,00",
        option: SHIRT,
        quantity: 1,
        search: "Camiseta",
      },
    ],
    []
  );
  await page
    .getByRole("radiogroup", { name: "Método de pagamento" })
    .getByRole("radio", { name: "Pix" })
    .check();
  await choose(page, page, "Perfil de pagamento", PROFILE);
}

async function refuseConfirmation(page: Page, message: string) {
  await page.getByRole("button", { name: "Confirmar venda" }).click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
}

/**
 * The server's refusal of a sale that names a payment profile archived or edited after it was chosen, against the
 * real database: the sale screen stays open while the profile changes by `/rpc` (never through the Formas de receber
 * screen), the confirmation is refused with the sentence of the model, no sale, payment or stock movement is written,
 * and what the screen offers afterwards ("Atualizar e revisar a venda") leads to one sale only.
 */
test.describe("forma de receber mudada depois de escolhida na Venda", () => {
  test.describe.configure({ timeout: 120_000 });

  async function setUp(
    browser: Parameters<Parameters<typeof test>[2]>[0]["browser"],
    testInfo: Parameters<Parameters<typeof test>[2]>[1],
    name: string
  ) {
    const zone = extremeTimeZone(testNow());
    const journey = await openJourney(browser, testInfo, name, {
      organization: { timezone: zone },
    });
    const organizationId = journey.organizationId as string;
    const { rpc } = journey.user;
    const shirt = await seedProduct(
      rpc,
      organizationId,
      "Camiseta lisa",
      "100.00"
    );
    await seedStock(
      rpc,
      organizationId,
      shirt.variantId,
      UNITS,
      "40.00",
      localDate(testNow(), zone)
    );
    const noFee = {
      fixedAmount: null,
      mode: "none" as const,
      percentage: null,
    };
    const created = await rpc.paymentProfile.create({
      name: PROFILE,
      organizationId,
      rules: [
        {
          anticipationFee: noFee,
          expectedSettlementDays: 1,
          installmentPlan: null,
          installments: null,
          method: "pix",
          processingFee: {
            fixedAmount: null,
            mode: "percentage",
            percentage: "3.5",
          },
        },
      ],
    });
    return { created, journey, organizationId, shirt };
  }

  test("arquivada: a venda é recusada sem gravar nada e, atualizada com Sem perfil, entra uma só", async ({
    browser,
    sql,
  }, testInfo) => {
    const { created, journey, organizationId, shirt } = await setUp(
      browser,
      testInfo,
      "forma-recusa-arquivada"
    );
    const { page } = journey;
    const before = { balance: UNITS, movements: 1, payments: 0, sales: 0 };
    expect(await stored(sql, organizationId, shirt.variantId)).toEqual(before);

    await openSaleWithProfile(page);
    await journey.user.rpc.paymentProfile.archive({
      expectedVersion: created.version,
      id: created.id,
      organizationId,
    });
    await expect
      .poll(async () => {
        const { rows } = await sql.query<{ archived: boolean }>(
          "SELECT archived_at IS NOT NULL AS archived FROM payment_profiles WHERE id = $1",
          [created.id]
        );
        return rows[0]?.archived;
      })
      .toBe(true);

    // AC-1.1: the refusal is the sentence of the model, and nothing was written
    await refuseConfirmation(page, ARCHIVED_REFUSAL);
    expect(await stored(sql, organizationId, shirt.variantId)).toEqual(before);

    await page
      .getByRole("button", { name: "Atualizar e revisar a venda" })
      .click();
    const profileField = page.getByRole("combobox", {
      exact: true,
      name: "Perfil de pagamento",
    });
    // the store has no active profile left, so the screen starts again on "Sem perfil"
    await expect(profileField).toContainText("Sem perfil de pagamento");
    await profileField.click();
    await expect(
      page.getByRole("option", { exact: true, name: "Sem perfil de pagamento" })
    ).toBeVisible();
    await expect(
      page.getByRole("option", { exact: true, name: PROFILE })
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("option", { exact: true, name: "Sem perfil de pagamento" })
    ).toBeHidden();
    await expect(profileField).toContainText("Sem perfil de pagamento");
    await confirmSale(page);

    await expect
      .poll(async () => stored(sql, organizationId, shirt.variantId))
      .toEqual({ balance: UNITS - 1, movements: 2, payments: 1, sales: 1 });
    expect(await storedPayments(sql, organizationId)).toEqual([
      {
        amount: SALE_CENTS,
        fee: null,
        feePercentage: null,
        method: "pix",
        profileId: null,
        profileVersion: null,
      },
    ]);
  });

  test("editada: a venda é recusada sem gravar nada e, revista a prévia, guarda a versão e a taxa novas", async ({
    browser,
    sql,
  }, testInfo) => {
    const { created, journey, organizationId, shirt } = await setUp(
      browser,
      testInfo,
      "forma-recusa-editada"
    );
    const { page } = journey;
    const before = { balance: UNITS, movements: 1, payments: 0, sales: 0 };
    const secondFee = percentOfCents(SALE_CENTS, SECOND_PERCENT);
    expect(secondFee, "oracle").toBe(420);

    await openSaleWithProfile(page);
    const preview = termValue(page.locator("body"), "Taxa de processamento");
    await expect(preview).toContainText(FIRST_PERCENT);

    const noFee = {
      fixedAmount: null,
      mode: "none" as const,
      percentage: null,
    };
    const edited = await journey.user.rpc.paymentProfile.update({
      expectedVersion: created.version,
      id: created.id,
      name: PROFILE,
      organizationId,
      rules: [
        {
          anticipationFee: noFee,
          expectedSettlementDays: 1,
          installmentPlan: null,
          installments: null,
          method: "pix",
          processingFee: {
            fixedAmount: null,
            mode: "percentage",
            percentage: "4.2",
          },
        },
      ],
    });
    expect(edited.profile.version).toBe(created.version + 1);

    // AC-1.2: the refusal is the sentence of the model, and no sale was written before the refresh
    await refuseConfirmation(page, EDITED_REFUSAL);
    expect(await stored(sql, organizationId, shirt.variantId)).toEqual(before);

    await page
      .getByRole("button", { name: "Atualizar e revisar a venda" })
      .click();
    await page
      .getByRole("button", { name: "Revisei a prévia atualizada" })
      .click();
    await expect(preview).toContainText(SECOND_PERCENT);
    await confirmSale(page);

    await expect
      .poll(async () => stored(sql, organizationId, shirt.variantId))
      .toEqual({ balance: UNITS - 1, movements: 2, payments: 1, sales: 1 });
    expect(await storedPayments(sql, organizationId)).toEqual([
      {
        amount: SALE_CENTS,
        fee: secondFee,
        feePercentage: 4.2,
        method: "pix",
        profileId: created.id,
        profileVersion: edited.profile.version,
      },
    ]);
  });
});
