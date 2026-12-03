import { isBeyondConfirmReach } from "./calendar";
import { type Journey, testNow } from "./fixtures";
import { type SaleAdjustments, seedCashSale } from "./seed";

type Item = Parameters<typeof seedCashSale>[2][number];

/**
 * A confirmed cash sale of the journey's store dated `occurredAt`. The server only takes a sale up to 30 days back and
 * its clock is the real one, so a date past `CONFIRM_REACH_DAYS` is confirmed at `testNow()` and the sale is then moved to its
 * date by SQL (`occurred_at` and the store's local `occurred_on`, the two columns every period reads), the way a
 * state `rpc` cannot produce enters. Within reach the sale is confirmed with its own date.
 */
export async function seedDatedSale(
  journey: Journey,
  items: Item[],
  occurredAt: string,
  adjustments: SaleAdjustments = []
): Promise<string> {
  const organizationId = journey.organizationId as string;
  const beyond = isBeyondConfirmReach(Date.parse(occurredAt), testNow());
  const saleId = await seedCashSale(
    journey.user.rpc,
    organizationId,
    items,
    beyond ? new Date(testNow()).toISOString() : occurredAt,
    adjustments
  );
  if (beyond) {
    const moved = await journey.sql.query(
      `UPDATE sales
          SET occurred_at = $3::timestamptz,
              occurred_on = ($3::timestamptz AT TIME ZONE organizations.timezone)::date
         FROM organizations
        WHERE sales.id = $1
          AND sales.organization_id = $2
          AND organizations.id = sales.organization_id`,
      [saleId, organizationId, occurredAt]
    );
    if (moved.rowCount !== 1) {
      throw new Error(`The sale ${saleId} was not moved to ${occurredAt}.`);
    }
  }
  return saleId;
}
