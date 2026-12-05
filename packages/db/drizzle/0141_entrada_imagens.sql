-- The pictures of the entry screen, the database part (ADR 0108): two tables of the platform, five audited functions
-- of the Admin and three new audit types. Expand only (ADR 0096): new tables, a wider check of the platform audit and
-- new functions; nothing is dropped, renamed or made NOT NULL, and no function the previous Worker calls is recreated.
--
-- * `platform_entry_art`: one row per picture, two objects each (large 4:5 of 1200 to 1600 px, small 800 x 1000, up to
--   1 MiB each), the framing (`focus`) and the position among the active ones. At most five are active, by the
--   database: the position is unique from 0 to 4 (DEFERRABLE, because a reorder swaps positions inside one UPDATE).
--   Removal is logical (the row stays for the audit, with no position) and `object_deleted_at` marks that the objects
--   left the bucket. No organization column, no personal data: content of the platform.
-- * `platform_entry_art_state`: one row with the version of the set, which serializes the commands and detects two
--   operators changing it at once.
-- * `admin_entry_art_list`, `_add`, `_reorder`, `_remove`, `_mark_object_deleted`: the only way to the tables, SECURITY
--   DEFINER of the Admin owner with a fixed search_path, each one starting with `admin_require_principal`. Only the
--   Admin runtime executes them; the tenant, catalog and ERP roles reach neither the tables nor the functions.
-- * `platform_audit_events_type_allowed` gains `entry_art.added`, `entry_art.reordered` and `entry_art.removed`.
-- The foreign keys lock `platform_principals` and the check replaced locks `platform_audit_events` against writes until
-- the migrator commits: better to fail and deploy again than to queue every audited command behind it.
SET LOCAL lock_timeout = '10s';--> statement-breakpoint
CREATE TABLE "platform_entry_art" (
	"content_type" text DEFAULT 'image/jpeg' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"focus" text DEFAULT 'center' NOT NULL,
	"id" uuid PRIMARY KEY NOT NULL,
	"large_bytes" integer NOT NULL,
	"large_height" smallint NOT NULL,
	"large_key" text NOT NULL,
	"large_sha256" "bytea" NOT NULL,
	"large_width" smallint NOT NULL,
	"object_deleted_at" timestamp with time zone,
	"position" smallint,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"small_bytes" integer NOT NULL,
	"small_height" smallint NOT NULL,
	"small_key" text NOT NULL,
	"small_sha256" "bytea" NOT NULL,
	"small_width" smallint NOT NULL,
	CONSTRAINT "platform_entry_art_large_key_unique" UNIQUE("large_key"),
	CONSTRAINT "platform_entry_art_small_key_unique" UNIQUE("small_key"),
	CONSTRAINT "platform_entry_art_position_unique" UNIQUE("position") DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "platform_entry_art_focus_allowed" CHECK ("platform_entry_art"."focus" IN ('center', 'top', 'bottom', 'left', 'right')),
	CONSTRAINT "platform_entry_art_content_type_allowed" CHECK ("platform_entry_art"."content_type" IN ('image/jpeg', 'image/webp')),
	CONSTRAINT "platform_entry_art_large_size" CHECK ("platform_entry_art"."large_width" BETWEEN 1200 AND 1600 AND "platform_entry_art"."large_height" BETWEEN 1500 AND 2000 AND abs("platform_entry_art"."large_height" * 4 - "platform_entry_art"."large_width" * 5) <= 5),
	CONSTRAINT "platform_entry_art_small_size" CHECK ("platform_entry_art"."small_width" = 800 AND "platform_entry_art"."small_height" = 1000),
	CONSTRAINT "platform_entry_art_bytes_allowed" CHECK ("platform_entry_art"."large_bytes" BETWEEN 1 AND 1048576 AND "platform_entry_art"."small_bytes" BETWEEN 1 AND 1048576),
	CONSTRAINT "platform_entry_art_sha256_allowed" CHECK (octet_length("platform_entry_art"."large_sha256") = 32 AND octet_length("platform_entry_art"."small_sha256") = 32),
	CONSTRAINT "platform_entry_art_keys_allowed" CHECK (large_key ~ '^entry-art/v1/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-large\.(jpg|webp)$' AND small_key ~ '^entry-art/v1/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-small\.(jpg|webp)$' AND starts_with(large_key, 'entry-art/v1/' || id::text || '/') AND starts_with(small_key, 'entry-art/v1/' || id::text || '/') AND (large_key ~ '\.jpg$') = (content_type = 'image/jpeg') AND (small_key ~ '\.jpg$') = (content_type = 'image/jpeg')),
	CONSTRAINT "platform_entry_art_position_allowed" CHECK ("platform_entry_art"."position" BETWEEN 0 AND 4),
	CONSTRAINT "platform_entry_art_removal_coherent" CHECK (("platform_entry_art"."removed_at" IS NULL) = ("platform_entry_art"."position" IS NOT NULL) AND ("platform_entry_art"."removed_at" IS NULL) = ("platform_entry_art"."removed_by" IS NULL) AND ("platform_entry_art"."object_deleted_at" IS NULL OR "platform_entry_art"."removed_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "platform_entry_art" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "platform_entry_art_state" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "platform_entry_art_state_singleton" CHECK ("platform_entry_art_state"."singleton"),
	CONSTRAINT "platform_entry_art_state_version" CHECK ("platform_entry_art_state"."version" >= 0)
);
--> statement-breakpoint
ALTER TABLE "platform_entry_art_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform_audit_events" DROP CONSTRAINT "platform_audit_events_type_allowed";--> statement-breakpoint
ALTER TABLE "platform_entry_art" ADD CONSTRAINT "platform_entry_art_created_by_platform_principals_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."platform_principals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_entry_art" ADD CONSTRAINT "platform_entry_art_removed_by_platform_principals_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."platform_principals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_audit_events" ADD CONSTRAINT "platform_audit_events_type_allowed" CHECK ("platform_audit_events"."event_type" IN ('support_case.opened', 'support_case.closed', 'tenant_access.granted', 'tenant_access.revoked', 'tenant_data.customers_read', 'pii.revealed', 'organization.suspended', 'organization.reactivated', 'billing.entitlement_grant_requested', 'billing.entitlement_granted', 'billing.entitlement_revoke_requested', 'billing.entitlement_revoked', 'privacy_case.stage_recorded', 'privacy_case.action_recorded', 'operational_incident.retry', 'organization.purge_scheduled', 'organization.purge_cancelled', 'organization.purge_completed', 'organization.legal_hold_placed', 'organization.legal_hold_released', 'organization.legal_hold_reviewed', 'access_log.read', 'closure_notice.reissued', 'closure_notice.dismissed', 'billing.refund_window_read', 'organization.marked_internal', 'organization.unmarked_internal', 'activation_funnel.read', 'billing.operator_renewal_cancel_requested', 'billing.operator_renewal_cancel_recorded', 'billing.operator_refund_requested', 'billing.operator_refund_recorded', 'entry_art.added', 'entry_art.reordered', 'entry_art.removed'));--> statement-breakpoint
CREATE POLICY "platform_entry_art_admin_owner_select" ON "platform_entry_art" AS PERMISSIVE FOR SELECT TO "polaris_admin_owner" USING (true);--> statement-breakpoint
CREATE POLICY "platform_entry_art_admin_owner_insert" ON "platform_entry_art" AS PERMISSIVE FOR INSERT TO "polaris_admin_owner" WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "platform_entry_art_admin_owner_update" ON "platform_entry_art" AS PERMISSIVE FOR UPDATE TO "polaris_admin_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "platform_entry_art_state_admin_owner_select" ON "platform_entry_art_state" AS PERMISSIVE FOR SELECT TO "polaris_admin_owner" USING (true);--> statement-breakpoint
CREATE POLICY "platform_entry_art_state_admin_owner_update" ON "platform_entry_art_state" AS PERMISSIVE FOR UPDATE TO "polaris_admin_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
-- The seed of the version: one row, and no way for the Admin owner to add or delete one (the grants below).
INSERT INTO public.platform_entry_art_state (singleton, version) VALUES (true, 0);--> statement-breakpoint
-- Forced row security, and no grant but the Admin owner's: not the tenant roles, not the catalog's, not the ERP's.
ALTER TABLE public.platform_entry_art FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE public.platform_entry_art_state FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE public.platform_entry_art, public.platform_entry_art_state FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime, polaris_admin_runtime;--> statement-breakpoint
-- A row is added whole and afterwards only moves, is removed or is marked as cleaned: the digests, the sizes and the keys
-- are never updated, and nothing is deleted (the removal is logical, for the audit).
GRANT SELECT, INSERT ON TABLE public.platform_entry_art TO polaris_admin_owner;--> statement-breakpoint
GRANT UPDATE (position, removed_at, removed_by, object_deleted_at) ON TABLE public.platform_entry_art TO polaris_admin_owner;--> statement-breakpoint
GRANT SELECT ON TABLE public.platform_entry_art_state TO polaris_admin_owner;--> statement-breakpoint
GRANT UPDATE (version) ON TABLE public.platform_entry_art_state TO polaris_admin_owner;--> statement-breakpoint
GRANT CREATE ON SCHEMA public TO polaris_admin_owner;--> statement-breakpoint
GRANT polaris_admin_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;--> statement-breakpoint
SET ROLE polaris_admin_owner;--> statement-breakpoint
-- The set the Admin shows: the active pictures in order with their objects, the version, and the removed ones whose
-- objects were not deleted yet (the cleanup). The digests go out in hex. For an active operator only.
CREATE FUNCTION public.admin_entry_art_list(p_principal uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  PERFORM public.admin_require_principal(p_principal);
  RETURN (
    SELECT pg_catalog.jsonb_build_object(
      'version', (SELECT state.version FROM public.platform_entry_art_state AS state WHERE state.singleton),
      'images', COALESCE(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', art.id,
            'position', art.position,
            'focus', art.focus,
            'contentType', art.content_type,
            'large', pg_catalog.jsonb_build_object(
              'key', art.large_key,
              'width', art.large_width,
              'height', art.large_height,
              'bytes', art.large_bytes,
              'sha256', pg_catalog.encode(art.large_sha256, 'hex')
            ),
            'small', pg_catalog.jsonb_build_object(
              'key', art.small_key,
              'width', art.small_width,
              'height', art.small_height,
              'bytes', art.small_bytes,
              'sha256', pg_catalog.encode(art.small_sha256, 'hex')
            ),
            'createdAt', art.created_at
          ) ORDER BY art.position
        ) FILTER (WHERE art.removed_at IS NULL),
        '[]'::jsonb
      ),
      'pendingCleanup', COALESCE(
        pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('id', art.id, 'largeKey', art.large_key, 'smallKey', art.small_key)
          ORDER BY art.removed_at, art.id
        ) FILTER (WHERE art.removed_at IS NOT NULL AND art.object_deleted_at IS NULL),
        '[]'::jsonb
      )
    )
    FROM public.platform_entry_art AS art
  );
END;
$function$;--> statement-breakpoint
-- Adds a picture at the end. The row of the state is locked first, so two commands never run side by side. The same id
-- with the same two digests is a replay and returns the row that exists, with no new version and no audit; the same id
-- with another digest, or a key already used by another row, is `entry_art_conflict`; the sixth active picture is
-- `entry_art_limit` (and the table refuses it anyway: the position is unique from 0 to 4). The sizes and the digests are
-- the ones the server computed from the sanitized files; the table checks them again.
CREATE FUNCTION public.admin_entry_art_add(
  p_principal uuid,
  p_id uuid,
  p_focus text,
  p_content_type text,
  p_large_key text,
  p_large_width integer,
  p_large_height integer,
  p_large_bytes integer,
  p_large_sha256 bytea,
  p_small_key text,
  p_small_width integer,
  p_small_height integer,
  p_small_bytes integer,
  p_small_sha256 bytea
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  current_version bigint;
  existing public.platform_entry_art%ROWTYPE;
  active_count integer;
  next_position integer;
BEGIN
  PERFORM public.admin_require_principal(p_principal);
  IF p_id IS NULL OR p_large_sha256 IS NULL OR p_small_sha256 IS NULL THEN
    RAISE EXCEPTION 'invalid_entry_art' USING ERRCODE = '22023';
  END IF;
  SELECT state.version INTO current_version
    FROM public.platform_entry_art_state AS state
   WHERE state.singleton
     FOR UPDATE;
  SELECT art.* INTO existing FROM public.platform_entry_art AS art WHERE art.id = p_id;
  IF FOUND THEN
    IF existing.large_sha256 = p_large_sha256 AND existing.small_sha256 = p_small_sha256 THEN
      RETURN pg_catalog.jsonb_build_object(
        'id', existing.id,
        'version', current_version,
        'position', existing.position,
        'removed', existing.removed_at IS NOT NULL,
        'replay', true,
        'largeKey', existing.large_key,
        'smallKey', existing.small_key
      );
    END IF;
    RAISE EXCEPTION 'entry_art_conflict';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.platform_entry_art AS art
     WHERE art.large_key IN (p_large_key, p_small_key) OR art.small_key IN (p_large_key, p_small_key)
  ) THEN
    RAISE EXCEPTION 'entry_art_conflict';
  END IF;
  SELECT pg_catalog.count(*), COALESCE(pg_catalog.max(art.position) + 1, 0)
    INTO active_count, next_position
    FROM public.platform_entry_art AS art
   WHERE art.removed_at IS NULL;
  IF active_count >= 5 THEN
    RAISE EXCEPTION 'entry_art_limit';
  END IF;
  INSERT INTO public.platform_entry_art (
    id, focus, content_type,
    large_key, large_width, large_height, large_bytes, large_sha256,
    small_key, small_width, small_height, small_bytes, small_sha256,
    position, created_by
  ) VALUES (
    p_id, p_focus, p_content_type,
    p_large_key, p_large_width, p_large_height, p_large_bytes, p_large_sha256,
    p_small_key, p_small_width, p_small_height, p_small_bytes, p_small_sha256,
    next_position, p_principal
  );
  UPDATE public.platform_entry_art_state AS state
     SET version = state.version + 1
   WHERE state.singleton
  RETURNING state.version INTO current_version;
  PERFORM public.admin_record_audit(p_principal, 'entry_art.added', NULL, NULL, 'entry_art', p_id::text, NULL);
  RETURN pg_catalog.jsonb_build_object(
    'id', p_id,
    'version', current_version,
    'position', next_position,
    'removed', false,
    'replay', false,
    'largeKey', p_large_key,
    'smallKey', p_small_key
  );
END;
$function$;--> statement-breakpoint
-- Sets the order of the active pictures: `p_ids` is exactly the active set, each once. An old version is
-- `entry_art_stale` (checked first: the operator must look at the new set), anything but the active set is
-- `entry_art_invalid_order`. The same order again changes nothing and records nothing.
CREATE FUNCTION public.admin_entry_art_reorder(p_principal uuid, p_ids uuid[], p_expected_version bigint)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  current_version bigint;
  requested_count integer;
BEGIN
  PERFORM public.admin_require_principal(p_principal);
  SELECT state.version INTO current_version
    FROM public.platform_entry_art_state AS state
   WHERE state.singleton
     FOR UPDATE;
  IF p_expected_version IS NULL OR p_expected_version <> current_version THEN
    RAISE EXCEPTION 'entry_art_stale';
  END IF;
  IF p_ids IS NULL OR pg_catalog.cardinality(p_ids) > 5 OR pg_catalog.array_position(p_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'entry_art_invalid_order';
  END IF;
  requested_count := COALESCE(pg_catalog.cardinality(p_ids), 0);
  IF requested_count <> (SELECT pg_catalog.count(DISTINCT requested.id) FROM pg_catalog.unnest(p_ids) AS requested(id))
     OR requested_count <> (SELECT pg_catalog.count(*) FROM public.platform_entry_art AS art WHERE art.removed_at IS NULL)
     OR EXISTS (
       SELECT 1 FROM pg_catalog.unnest(p_ids) AS requested(id)
        WHERE NOT EXISTS (
          SELECT 1 FROM public.platform_entry_art AS art
           WHERE art.id = requested.id AND art.removed_at IS NULL
        )
     ) THEN
    RAISE EXCEPTION 'entry_art_invalid_order';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM pg_catalog.unnest(p_ids) WITH ORDINALITY AS requested(id, ordinal)
      JOIN public.platform_entry_art AS art ON art.id = requested.id
     WHERE art.position <> requested.ordinal - 1
  ) THEN
    RETURN pg_catalog.jsonb_build_object('version', current_version, 'changed', false);
  END IF;
  UPDATE public.platform_entry_art AS art
     SET position = (requested.ordinal - 1)::smallint
    FROM pg_catalog.unnest(p_ids) WITH ORDINALITY AS requested(id, ordinal)
   WHERE art.id = requested.id;
  UPDATE public.platform_entry_art_state AS state
     SET version = state.version + 1
   WHERE state.singleton
  RETURNING state.version INTO current_version;
  PERFORM public.admin_record_audit(p_principal, 'entry_art.reordered', NULL, NULL, 'entry_art', NULL, NULL);
  RETURN pg_catalog.jsonb_build_object('version', current_version, 'changed', true);
END;
$function$;--> statement-breakpoint
-- Removes a picture (logically) and closes the gap in the positions. A picture that is already removed comes back
-- unchanged whatever the version the caller holds (a replay of its own removal is stale by then); an unknown id is
-- `entry_art_not_found`; an old version is `entry_art_stale`.
CREATE FUNCTION public.admin_entry_art_remove(p_principal uuid, p_id uuid, p_expected_version bigint)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  current_version bigint;
  target public.platform_entry_art%ROWTYPE;
BEGIN
  PERFORM public.admin_require_principal(p_principal);
  SELECT state.version INTO current_version
    FROM public.platform_entry_art_state AS state
   WHERE state.singleton
     FOR UPDATE;
  SELECT art.* INTO target FROM public.platform_entry_art AS art WHERE art.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry_art_not_found';
  END IF;
  IF target.removed_at IS NOT NULL THEN
    RETURN pg_catalog.jsonb_build_object('id', p_id, 'version', current_version, 'changed', false);
  END IF;
  IF p_expected_version IS NULL OR p_expected_version <> current_version THEN
    RAISE EXCEPTION 'entry_art_stale';
  END IF;
  UPDATE public.platform_entry_art AS art
     SET removed_at = pg_catalog.now(), removed_by = p_principal, position = NULL
   WHERE art.id = p_id;
  UPDATE public.platform_entry_art AS art
     SET position = art.position - 1
   WHERE art.removed_at IS NULL AND art.position > target.position;
  UPDATE public.platform_entry_art_state AS state
     SET version = state.version + 1
   WHERE state.singleton
  RETURNING state.version INTO current_version;
  PERFORM public.admin_record_audit(p_principal, 'entry_art.removed', NULL, NULL, 'entry_art', p_id::text, NULL);
  RETURN pg_catalog.jsonb_build_object('id', p_id, 'version', current_version, 'changed', true);
END;
$function$;--> statement-breakpoint
-- The cleanup of the bucket: records that the objects of a removed picture were deleted. Only a removed one (an active
-- picture is `entry_art_not_removed`, an unknown id `entry_art_not_found`); a second call changes nothing. It changes
-- neither the version nor the audit: what the visitor sees did not change.
CREATE FUNCTION public.admin_entry_art_mark_object_deleted(p_principal uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  target public.platform_entry_art%ROWTYPE;
BEGIN
  PERFORM public.admin_require_principal(p_principal);
  SELECT art.* INTO target FROM public.platform_entry_art AS art WHERE art.id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry_art_not_found';
  END IF;
  IF target.removed_at IS NULL THEN
    RAISE EXCEPTION 'entry_art_not_removed';
  END IF;
  IF target.object_deleted_at IS NULL THEN
    UPDATE public.platform_entry_art AS art
       SET object_deleted_at = pg_catalog.now()
     WHERE art.id = p_id;
  END IF;
  RETURN pg_catalog.jsonb_build_object('id', p_id, 'changed', target.object_deleted_at IS NULL);
END;
$function$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_entry_art_list(uuid) FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_entry_art_add(uuid, uuid, text, text, text, integer, integer, integer, bytea, text, integer, integer, integer, bytea) FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_entry_art_reorder(uuid, uuid[], bigint) FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_entry_art_remove(uuid, uuid, bigint) FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_entry_art_mark_object_deleted(uuid, uuid) FROM PUBLIC, polaris_pr11_runtime, polaris_billing_runtime, polaris_catalog_runtime, polaris_privacy_runtime, polaris_outbox_runtime, polaris_auth_runtime, polaris_media_cleanup_runtime, polaris_onboarding_runtime;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_entry_art_list(uuid) TO polaris_admin_runtime;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_entry_art_add(uuid, uuid, text, text, text, integer, integer, integer, bytea, text, integer, integer, integer, bytea) TO polaris_admin_runtime;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_entry_art_reorder(uuid, uuid[], bigint) TO polaris_admin_runtime;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_entry_art_remove(uuid, uuid, bigint) TO polaris_admin_runtime;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_entry_art_mark_object_deleted(uuid, uuid) TO polaris_admin_runtime;--> statement-breakpoint
RESET ROLE;--> statement-breakpoint
REVOKE polaris_admin_owner FROM CURRENT_USER;--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM polaris_admin_owner;--> statement-breakpoint
-- The end state, as 0105 checks its own (a REVOKE or an ALTER without the right is only a WARNING on Neon): the five
-- functions belong to the Admin owner, are SECURITY DEFINER with a fixed search_path and are executed by the Admin
-- runtime alone; the owner kept no CREATE on public and the migrator no SET or INHERIT on it; both tables have forced
-- row security, the Admin owner can neither delete nor update whole rows (only the columns granted above) and no other
-- polaris role reaches them but the backup login of ADR 0099, read-only and exactly as documented.
DO $end_state$
BEGIN
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc AS p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('admin_entry_art_list', 'admin_entry_art_add', 'admin_entry_art_reorder',
                           'admin_entry_art_remove', 'admin_entry_art_mark_object_deleted')
         AND p.proowner = 'polaris_admin_owner'::regrole
         AND p.prosecdef
         AND p.proconfig = ARRAY['search_path=pg_catalog, public, pg_temp']) <> 5 THEN
    RAISE EXCEPTION 'the entry art functions do not have their owner or their search_path';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) AS acl
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('admin_entry_art_list', 'admin_entry_art_add', 'admin_entry_art_reorder',
                         'admin_entry_art_remove', 'admin_entry_art_mark_object_deleted')
       AND acl.privilege_type = 'EXECUTE'
       AND acl.grantee NOT IN ('polaris_admin_owner'::regrole, 'polaris_admin_runtime'::regrole)
  ) OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc AS p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname IN ('admin_entry_art_list', 'admin_entry_art_add', 'admin_entry_art_reorder',
                         'admin_entry_art_remove', 'admin_entry_art_mark_object_deleted')
       AND (p.proacl IS NULL
            OR NOT pg_catalog.has_function_privilege('polaris_admin_runtime', p.oid, 'EXECUTE'))
  ) THEN
    RAISE EXCEPTION 'only the Admin runtime may execute the entry art functions';
  END IF;
  IF pg_catalog.has_schema_privilege('polaris_admin_owner', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'polaris_admin_owner kept CREATE on schema public';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_auth_members AS m
     WHERE m.member = (SELECT r.oid FROM pg_catalog.pg_roles AS r WHERE r.rolname = CURRENT_USER)
       AND m.roleid = 'polaris_admin_owner'::regrole
       AND (m.set_option OR m.inherit_option)
  ) THEN
    RAISE EXCEPTION 'the migrator kept SET or INHERIT on polaris_admin_owner';
  END IF;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_class AS c
       WHERE c.oid IN ('public.platform_entry_art'::regclass, 'public.platform_entry_art_state'::regclass)
         AND c.relrowsecurity AND c.relforcerowsecurity) <> 2 THEN
    RAISE EXCEPTION 'the entry art tables must have forced row security';
  END IF;
  IF pg_catalog.has_table_privilege('polaris_admin_owner', 'public.platform_entry_art', 'DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR pg_catalog.has_table_privilege('polaris_admin_owner', 'public.platform_entry_art_state', 'INSERT,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR pg_catalog.has_table_privilege('polaris_admin_owner', 'public.platform_entry_art', 'UPDATE')
     OR pg_catalog.has_table_privilege('polaris_admin_owner', 'public.platform_entry_art_state', 'UPDATE') THEN
    RAISE EXCEPTION 'the Admin owner may only read and insert pictures and update the allowed columns';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles AS r
     WHERE r.rolname LIKE 'polaris%' AND r.rolname <> 'polaris_admin_owner'
       -- the backup login of ADR 0099 reads every table through pg_read_all_data; it is left out only while it is exactly
       -- that login (the attributes staging:verify-database checks), with no other membership, nothing owned or granted
       -- on these tables and no write privilege from anywhere, so any other way to them still counts
       AND (r.rolname = 'polaris_backup_reader'
                AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole
                AND NOT r.rolreplication AND r.rolbypassrls AND NOT r.rolinherit AND r.rolconnlimit = 2
                AND COALESCE('default_transaction_read_only=on' = ANY (r.rolconfig), false)
                AND NOT EXISTS (
                  SELECT 1 FROM pg_catalog.pg_auth_members AS m
                   WHERE m.member = r.oid
                     AND NOT (m.roleid = 'pg_read_all_data'::regrole
                              AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option))
                AND NOT EXISTS (
                  SELECT 1 FROM pg_catalog.pg_class AS c
                   WHERE c.oid IN ('public.platform_entry_art'::regclass, 'public.platform_entry_art_state'::regclass)
                     AND (c.relowner = r.oid
                          OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(c.relacl) AS a WHERE a.grantee = r.oid)
                          OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS t
                                      CROSS JOIN LATERAL pg_catalog.aclexplode(t.attacl) AS a
                                      WHERE t.attrelid = c.oid AND a.grantee = r.oid)
                          OR pg_catalog.has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                          OR pg_catalog.has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')))) IS NOT TRUE
       AND (pg_catalog.has_table_privilege(r.oid, 'public.platform_entry_art', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR pg_catalog.has_any_column_privilege(r.oid, 'public.platform_entry_art', 'SELECT,INSERT,UPDATE,REFERENCES')
            OR pg_catalog.has_table_privilege(r.oid, 'public.platform_entry_art_state', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR pg_catalog.has_any_column_privilege(r.oid, 'public.platform_entry_art_state', 'SELECT,INSERT,UPDATE,REFERENCES'))
  ) THEN
    RAISE EXCEPTION 'a polaris role other than the Admin owner reaches the entry art tables';
  END IF;
END
$end_state$;--> statement-breakpoint
-- the migrator runs the pending migrations in one transaction: the timeout of this one stops here
RESET lock_timeout;
