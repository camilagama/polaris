-- The store's low-stock limit: one whole number from 1 to 9999, or NULL for the warning turned off. Expand only (ADR 0096):
-- the column is nullable with no default, so the Worker of the previous version never writes it, a store that exists
-- keeps it NULL (off) with no backfill, and the Worker of this version reads the NULL as "off".
--
-- The runtime changes it, and only it (and `updated_at`): UPDATE is granted by column, never on the table, and the
-- update policy is the one of the read (the request's own active organization, for a member still active in it).
-- A data export holds every column of the organization, so the reader of a closed organization's export gets SELECT on
-- the new column, column by column, as every exported column has (migration 0085).
--
-- The registry of the tenant audit events gains `stock_alert.threshold_changed` (operational): the CHECK is rebuilt in
-- the same migration and the generated class takes the same expression in place, never dropped and added again.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "low_stock_threshold" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_low_stock_threshold_range" CHECK ("organizations"."low_stock_threshold" IS NULL OR "organizations"."low_stock_threshold" BETWEEN 1 AND 9999);--> statement-breakpoint
CREATE POLICY "organizations_active_tenant_update" ON "organizations" AS PERMISSIVE FOR UPDATE TO "polaris_pr11_runtime" USING (
        "organizations"."id" = NULLIF(current_setting('app.organization_id', true), '')
        AND "organizations"."status" = 'active'
        AND EXISTS (
          SELECT 1
          FROM public.memberships AS membership_scope
          WHERE membership_scope.organization_id = "organizations"."id"
            AND membership_scope.user_id = NULLIF(current_setting('app.user_id', true), '')
            AND membership_scope.status = 'active'
        )
      ) WITH CHECK (
        "organizations"."id" = NULLIF(current_setting('app.organization_id', true), '')
        AND "organizations"."status" = 'active'
        AND EXISTS (
          SELECT 1
          FROM public.memberships AS membership_scope
          WHERE membership_scope.organization_id = "organizations"."id"
            AND membership_scope.user_id = NULLIF(current_setting('app.user_id', true), '')
            AND membership_scope.status = 'active'
        )
      );--> statement-breakpoint
GRANT UPDATE (low_stock_threshold, updated_at) ON TABLE public.organizations TO polaris_pr11_runtime;--> statement-breakpoint
GRANT SELECT (low_stock_threshold) ON TABLE public.organizations TO polaris_closed_export_reader;--> statement-breakpoint
ALTER TABLE "tenant_audit_event" DROP CONSTRAINT "tenant_audit_event_type_registered";--> statement-breakpoint
ALTER TABLE "tenant_audit_event" ALTER COLUMN "event_class" SET EXPRESSION AS (CASE WHEN event_type IN ('billing.checkout_started', 'billing.command_in_progress', 'billing.command_rate_limited', 'billing.command_refused', 'billing.owner_renewal_cancel_requested', 'billing.refund_requested', 'customer.anonymized', 'data_export.downloaded', 'data_export.failed', 'data_export.ready', 'data_export.requested', 'offline_grant.issued', 'offline_grant.revoked', 'organization.closure_recovered', 'organization.closure_requested', 'organization.created', 'product.published_to_catalog', 'product.unpublished_from_catalog', 'public_catalog.profile_created', 'public_catalog.profile_updated', 'public_catalog.published', 'public_catalog.unpublished') THEN 'security' ELSE 'operational' END);--> statement-breakpoint
ALTER TABLE "tenant_audit_event" ADD CONSTRAINT "tenant_audit_event_type_registered" CHECK ("tenant_audit_event"."event_type" IN ('billing.checkout_started', 'billing.command_in_progress', 'billing.command_rate_limited', 'billing.command_refused', 'billing.owner_renewal_cancel_requested', 'billing.refund_requested', 'customer.anonymized', 'data_export.downloaded', 'data_export.failed', 'data_export.ready', 'data_export.requested', 'offline_grant.issued', 'offline_grant.revoked', 'organization.closure_recovered', 'organization.closure_requested', 'organization.created', 'product.published_to_catalog', 'product.unpublished_from_catalog', 'public_catalog.profile_created', 'public_catalog.profile_updated', 'public_catalog.published', 'public_catalog.unpublished', 'billing.overdue_payment_opened', 'category.archived', 'category.created', 'category.deleted', 'category.renamed', 'category.restored', 'customer.archived', 'customer.created', 'customer.restored', 'customer.updated', 'expense.created', 'expense.restored', 'expense.updated', 'expense.voided', 'expense_category.archived', 'expense_category.created', 'expense_category.renamed', 'expense_category.restored', 'expense_rule.archived', 'expense_rule.created', 'expense_rule.generated', 'expense_rule.restored', 'expense_rule.updated', 'goal.cancelled', 'goal.completed', 'goal.created', 'goal.missed', 'goal.target_changed', 'goal.updated', 'inventory.movement_recorded', 'operational_selection.changed', 'payment_profile.archived', 'payment_profile.created', 'payment_profile.restored', 'payment_profile.updated', 'product.archived', 'product.created', 'product.deleted', 'product.media_removed', 'product.media_reordered', 'product.media_uploaded', 'product.restored', 'product.updated', 'product.variants_configured', 'product_variant.list_price_changed', 'product_variant.sku_changed', 'sale.cancelled', 'sale.confirmed', 'sale.returned', 'sale_customer_link.assigned', 'sale_customer_link.reassigned', 'sale_customer_link.unassigned', 'stock_alert.threshold_changed'));--> statement-breakpoint
RESET lock_timeout;
