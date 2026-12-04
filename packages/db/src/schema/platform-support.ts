import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organizations } from "./organization";
import { platformPrincipals } from "./platform";

const ownerRole = "polaris_admin_owner";

/**
 * Support and privacy cases (plan PR96, ADR 0072): why an operator is looking at
 * an organization. A case names the organization, the reason and who opened it;
 * a temporary grant to read that organization's records hangs from an open case.
 * The Admin reaches this table only through functions that also write the audit.
 */
export const supportCases = pgTable(
  "support_cases",
  {
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by").references(() => platformPrincipals.id),
    /** Typed by the operator: what is being looked into. Never tenant data. */
    context: text("context"),
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    kind: text("kind").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    openedBy: uuid("opened_by")
      .notNull()
      .references(() => platformPrincipals.id),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    resolution: text("resolution"),
    status: text("status").default("open").notNull(),
  },
  (table) => [
    unique("support_cases_id_organization_unique").on(
      table.id,
      table.organizationId
    ),
    index("support_cases_organization_idx").on(table.organizationId, table.id),
    index("support_cases_status_idx").on(table.status, table.id),
    check(
      "support_cases_kind_allowed",
      sql`${table.kind} IN ('support', 'privacy')`
    ),
    check(
      "support_cases_status_allowed",
      sql`${table.status} IN ('open', 'closed')`
    ),
    check(
      "support_cases_reason_allowed",
      sql`char_length(${table.reason}) BETWEEN 1 AND 500 AND ${table.reason} = btrim(${table.reason})`
    ),
    check(
      "support_cases_context_allowed",
      sql`${table.context} IS NULL OR char_length(${table.context}) BETWEEN 1 AND 2000`
    ),
    check(
      "support_cases_resolution_allowed",
      sql`${table.resolution} IS NULL OR char_length(${table.resolution}) BETWEEN 1 AND 500`
    ),
    check(
      "support_cases_closing_coherent",
      sql`(${table.status} = 'open' AND ${table.closedAt} IS NULL AND ${table.closedBy} IS NULL AND ${table.resolution} IS NULL) OR (${table.status} = 'closed' AND ${table.closedAt} IS NOT NULL AND ${table.closedBy} IS NOT NULL)`
    ),
    pgPolicy("support_cases_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("support_cases_admin_owner_insert", {
      for: "insert",
      to: ownerRole,
      withCheck: sql`true`,
    }),
    pgPolicy("support_cases_admin_owner_update", {
      for: "update",
      to: ownerRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ]
).enableRLS();

/**
 * A temporary read-only grant on one organization, for one operator, hanging
 * from an open case (plan PR97). It has an end by design (at most four hours),
 * can only be shortened by revoking it, and is the only thing that lets the
 * Admin read the organization's records.
 */
export const tenantAccessGrants = pgTable(
  "tenant_access_grants",
  {
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    organizationId: text("organization_id").notNull(),
    principalId: uuid("principal_id")
      .notNull()
      .references(() => platformPrincipals.id),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedBy: uuid("revoked_by").references(() => platformPrincipals.id),
    startsAt: timestamp("starts_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    supportCaseId: uuid("support_case_id").notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.supportCaseId, table.organizationId],
      foreignColumns: [supportCases.id, supportCases.organizationId],
      name: "tenant_access_grants_case_organization_fk",
    }).onDelete("restrict"),
    index("tenant_access_grants_case_idx").on(table.supportCaseId),
    index("tenant_access_grants_principal_idx").on(
      table.principalId,
      table.expiresAt
    ),
    check(
      "tenant_access_grants_window_allowed",
      sql`${table.expiresAt} > ${table.startsAt} AND ${table.expiresAt} <= ${table.startsAt} + interval '4 hours'`
    ),
    check(
      "tenant_access_grants_revocation_coherent",
      sql`(${table.revokedAt} IS NULL) = (${table.revokedBy} IS NULL)`
    ),
    pgPolicy("tenant_access_grants_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("tenant_access_grants_admin_owner_insert", {
      for: "insert",
      to: ownerRole,
      withCheck: sql`true`,
    }),
    pgPolicy("tenant_access_grants_admin_owner_update", {
      for: "update",
      to: ownerRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ]
).enableRLS();

/**
 * The administrative audit (plan PR99 of the source design): stricter than
 * logging. Append-only, written by the same functions that do the thing, and
 * never holding the sensitive value itself: a reveal records which field of
 * which record, not what it said.
 */
export const platformAuditEvents = pgTable(
  "platform_audit_events",
  {
    /**
     * Who acted: an operator (`principal`, the principal is required) or Polaris itself (`system`, no
     * principal and no case): only the purge of a closed organization scheduled and completed on its own
     * (ADR 0102). A system event has no case, so the case views of the Admin never list one.
     */
    actor: text("actor").default("principal").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** A short, non-sensitive note (a field name, a count, a duration). */
    detail: text("detail"),
    entityId: text("entity_id"),
    entityType: text("entity_type"),
    eventType: text("event_type").notNull(),
    id: uuid("id").default(sql`uuidv7()`).primaryKey(),
    organizationId: text("organization_id"),
    /** Null only for an event of the system (`actor = 'system'`). */
    principalId: uuid("principal_id").references(() => platformPrincipals.id),
    supportCaseId: uuid("support_case_id"),
  },
  (table) => [
    index("platform_audit_events_case_idx").on(table.supportCaseId, table.id),
    index("platform_audit_events_organization_idx").on(
      table.organizationId,
      table.id
    ),
    index("platform_audit_events_principal_event_idx").on(
      table.principalId,
      table.eventType,
      table.createdAt
    ),
    check(
      "platform_audit_events_type_allowed",
      sql`${table.eventType} IN ('support_case.opened', 'support_case.closed', 'tenant_access.granted', 'tenant_access.revoked', 'tenant_data.customers_read', 'pii.revealed', 'organization.suspended', 'organization.reactivated', 'billing.entitlement_grant_requested', 'billing.entitlement_granted', 'billing.entitlement_revoke_requested', 'billing.entitlement_revoked', 'privacy_case.stage_recorded', 'privacy_case.action_recorded', 'operational_incident.retry', 'organization.purge_scheduled', 'organization.purge_cancelled', 'organization.purge_completed', 'organization.legal_hold_placed', 'organization.legal_hold_released', 'organization.legal_hold_reviewed', 'access_log.read', 'closure_notice.reissued', 'closure_notice.dismissed', 'billing.refund_window_read', 'organization.marked_internal', 'organization.unmarked_internal', 'activation_funnel.read', 'billing.operator_renewal_cancel_requested', 'billing.operator_renewal_cancel_recorded', 'billing.operator_refund_requested', 'billing.operator_refund_recorded', 'entry_art.added', 'entry_art.reordered', 'entry_art.removed')`
    ),
    check(
      "platform_audit_events_detail_allowed",
      sql`${table.detail} IS NULL OR char_length(${table.detail}) <= 200`
    ),
    check(
      "platform_audit_events_actor_coherent",
      sql`(${table.actor} = 'principal' AND ${table.principalId} IS NOT NULL)
        OR (${table.actor} = 'system' AND ${table.principalId} IS NULL AND ${table.supportCaseId} IS NULL
            AND ${table.eventType} IN ('organization.purge_scheduled', 'organization.purge_completed'))`
    ),
    pgPolicy("platform_audit_events_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("platform_audit_events_admin_owner_insert", {
      for: "insert",
      to: ownerRole,
      withCheck: sql`true`,
    }),
    // the events the purge writes itself (ADR 0081 and 0102): the completion, once the organization is `purged`, by
    // whoever scheduled it (the operator and the case, or the system with neither); and the schedule of the system,
    // once the organization is `purge_pending` by the closure period
    pgPolicy("platform_audit_events_purge_owner_insert", {
      for: "insert",
      to: "polaris_purge_owner",
      withCheck: sql`entity_type = 'organization'
        AND entity_id = organization_id
        AND detail IS NULL
        AND ((event_type = 'organization.purge_completed'
              AND EXISTS (SELECT 1 FROM public.organizations AS purge_scope WHERE purge_scope.id = platform_audit_events.organization_id AND purge_scope.status = 'purged')
              AND EXISTS (SELECT 1 FROM public.organization_purges AS purge_plan WHERE purge_plan.organization_id = platform_audit_events.organization_id
                            AND purge_plan.scheduled_by IS NOT DISTINCT FROM platform_audit_events.principal_id
                            AND purge_plan.support_case_id IS NOT DISTINCT FROM platform_audit_events.support_case_id
                            AND platform_audit_events.actor = CASE purge_plan.trigger WHEN 'closure_period' THEN 'system' ELSE 'principal' END))
          OR (event_type = 'organization.purge_scheduled'
              AND actor = 'system'
              AND EXISTS (SELECT 1 FROM public.organizations AS purge_scope WHERE purge_scope.id = platform_audit_events.organization_id AND purge_scope.status = 'purge_pending')
              AND EXISTS (SELECT 1 FROM public.organization_purges AS purge_plan WHERE purge_plan.organization_id = platform_audit_events.organization_id
                            AND purge_plan.trigger = 'closure_period' AND purge_plan.purged_at IS NULL)))`,
    }),
  ]
).enableRLS();

/**
 * The stores of Polaris itself (QA, the owner's and the team's), kept out of the activation funnel (corte 2.4,
 * ADR 0071 amended). A table of the platform, not a column of `organizations`: the tenant reads and inserts rows
 * there, and this table has no grant to the tenant, billing or catalog roles. Only the Admin owner reads it, and
 * only `admin_classify_organization` (audited) or the database owner (the QA seed) writes it. No personal data:
 * the store, the instant and the operator who marked it (none when the seed did). It leaves with the row of the
 * organization (cascade); the purge keeps that row (status `purged`), so the marker survives the purge.
 */
export const platformInternalOrganizations = pgTable(
  "platform_internal_organizations",
  {
    markedAt: timestamp("marked_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    /** Null when the database owner marked it (the QA seed), never from the Admin. */
    markedBy: uuid("marked_by").references(() => platformPrincipals.id),
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
  },
  () => [
    pgPolicy("platform_internal_organizations_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("platform_internal_organizations_admin_owner_insert", {
      for: "insert",
      to: ownerRole,
      withCheck: sql`true`,
    }),
    pgPolicy("platform_internal_organizations_admin_owner_delete", {
      for: "delete",
      to: ownerRole,
      using: sql`true`,
    }),
  ]
).enableRLS();
