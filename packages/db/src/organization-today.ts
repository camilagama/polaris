import { calendarDateInTimeZone } from "@polaris/domain/sales/confirm-sale";
import { eq } from "drizzle-orm";
import { organizations } from "./schema/organization";
import {
  TenantAuthorizationError,
  type TenantRequestIdentity,
  type TenantRequestTransaction,
} from "./tenant-transaction";

/** Today's calendar date in the organization's time zone (`YYYY-MM-DD`): the date of a movement the server dates. */
export async function organizationToday(
  transaction: TenantRequestTransaction,
  identity: TenantRequestIdentity
): Promise<string> {
  const [organization] = await transaction
    .select({ timezone: organizations.timezone })
    .from(organizations)
    .where(eq(organizations.id, identity.organizationId))
    .limit(1);
  if (!organization) {
    throw new TenantAuthorizationError("tenant_access_denied");
  }
  return calendarDateInTimeZone(new Date(), organization.timezone);
}
