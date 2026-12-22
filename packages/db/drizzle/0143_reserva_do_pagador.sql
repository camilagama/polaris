-- The payer's reservation (ADR 0101): the exclusivity of the Pix checkouts of one CPF or CNPJ becomes a row with a
-- validity, so a checkout never holds a connection of the billing role while it calls the provider. Expand only
-- (ADR 0096): one new table with its policies and grants; nothing existing is touched, and the previous Worker never
-- reads it. The row names no organization, user or payer: the key is 8 hex digits of a keyed digest of the document.
-- RLS forced, only `polaris_billing_runtime` reaches it, and of an existing row it only rewrites the token and the
-- validity.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
CREATE TABLE "billing_payer_reservations" (
	"expires_at" timestamp with time zone NOT NULL,
	"payer_lock_key" text PRIMARY KEY NOT NULL,
	"token" uuid NOT NULL,
	CONSTRAINT "billing_payer_reservations_key_shape" CHECK ("billing_payer_reservations"."payer_lock_key" ~ '^[0-9a-f]{8}$')
);
--> statement-breakpoint
ALTER TABLE "billing_payer_reservations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "billing_payer_reservations_billing_runtime_select" ON "billing_payer_reservations" AS PERMISSIVE FOR SELECT TO "polaris_billing_runtime" USING (true);--> statement-breakpoint
CREATE POLICY "billing_payer_reservations_billing_runtime_insert" ON "billing_payer_reservations" AS PERMISSIVE FOR INSERT TO "polaris_billing_runtime" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "billing_payer_reservations_billing_runtime_update" ON "billing_payer_reservations" AS PERMISSIVE FOR UPDATE TO "polaris_billing_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "billing_payer_reservations_billing_runtime_delete" ON "billing_payer_reservations" AS PERMISSIVE FOR DELETE TO "polaris_billing_runtime" USING (true);--> statement-breakpoint
ALTER TABLE public.billing_payer_reservations FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE public.billing_payer_reservations FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_admin_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE public.billing_payer_reservations TO polaris_billing_runtime;--> statement-breakpoint
GRANT UPDATE (token, expires_at) ON TABLE public.billing_payer_reservations TO polaris_billing_runtime;--> statement-breakpoint
-- the migrator runs the pending migrations in one transaction: the timeout of this one stops here
RESET lock_timeout;
