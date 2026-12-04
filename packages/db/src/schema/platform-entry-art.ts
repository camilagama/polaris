import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  integer,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { platformPrincipals } from "./platform";

const ownerRole = "polaris_admin_owner";

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => "bytea",
});

const uuidText = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * The pictures of the entry screen, written by an operator in the Admin and read by the anonymous visitor of
 * `/entrar` (ADR 0108). Content of the platform, never of a store: no organization column, no personal data. Each row
 * holds two objects of the platform bucket, a large one (4:5, 1200 to 1600 px wide) and a small one (800 x 1000), and
 * the framing the screen uses. At most five are active: the position (0 to 4) is unique among them, so the ceiling is
 * the database's, not only the function's. Removal is logical (the row stays for the audit, without a position);
 * `object_deleted_at` marks that the objects were deleted. Dimensions, sizes and digests are the ones the server
 * computed from the sanitized files, never a header of the client. The Admin reaches the table only through the
 * `admin_entry_art_*` functions.
 */
export const platformEntryArt = pgTable(
  "platform_entry_art",
  {
    contentType: text("content_type").default("image/jpeg").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => platformPrincipals.id),
    focus: text("focus").default("center").notNull(),
    id: uuid("id").primaryKey(),
    largeBytes: integer("large_bytes").notNull(),
    largeHeight: smallint("large_height").notNull(),
    largeKey: text("large_key").notNull(),
    largeSha256: bytea("large_sha256").notNull(),
    largeWidth: smallint("large_width").notNull(),
    objectDeletedAt: timestamp("object_deleted_at", { withTimezone: true }),
    position: smallint("position"),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by").references(() => platformPrincipals.id),
    smallBytes: integer("small_bytes").notNull(),
    smallHeight: smallint("small_height").notNull(),
    smallKey: text("small_key").notNull(),
    smallSha256: bytea("small_sha256").notNull(),
    smallWidth: smallint("small_width").notNull(),
  },
  (table) => [
    unique("platform_entry_art_large_key_unique").on(table.largeKey),
    unique("platform_entry_art_small_key_unique").on(table.smallKey),
    unique("platform_entry_art_position_unique").on(table.position),
    check(
      "platform_entry_art_focus_allowed",
      sql`${table.focus} IN ('center', 'top', 'bottom', 'left', 'right')`
    ),
    check(
      "platform_entry_art_content_type_allowed",
      sql`${table.contentType} IN ('image/jpeg', 'image/webp')`
    ),
    check(
      "platform_entry_art_large_size",
      sql`${table.largeWidth} BETWEEN 1200 AND 1600 AND ${table.largeHeight} BETWEEN 1500 AND 2000 AND abs(${table.largeHeight} * 4 - ${table.largeWidth} * 5) <= 5`
    ),
    check(
      "platform_entry_art_small_size",
      sql`${table.smallWidth} = 800 AND ${table.smallHeight} = 1000`
    ),
    check(
      "platform_entry_art_bytes_allowed",
      sql`${table.largeBytes} BETWEEN 1 AND 1048576 AND ${table.smallBytes} BETWEEN 1 AND 1048576`
    ),
    check(
      "platform_entry_art_sha256_allowed",
      sql`octet_length(${table.largeSha256}) = 32 AND octet_length(${table.smallSha256}) = 32`
    ),
    check(
      "platform_entry_art_keys_allowed",
      sql.raw(
        `large_key ~ '^entry-art/v1/${uuidText}/${uuidText}-large\\.(jpg|webp)$' AND small_key ~ '^entry-art/v1/${uuidText}/${uuidText}-small\\.(jpg|webp)$' AND starts_with(large_key, 'entry-art/v1/' || id::text || '/') AND starts_with(small_key, 'entry-art/v1/' || id::text || '/') AND (large_key ~ '\\.jpg$') = (content_type = 'image/jpeg') AND (small_key ~ '\\.jpg$') = (content_type = 'image/jpeg')`
      )
    ),
    check(
      "platform_entry_art_position_allowed",
      sql`${table.position} BETWEEN 0 AND 4`
    ),
    check(
      "platform_entry_art_removal_coherent",
      sql`(${table.removedAt} IS NULL) = (${table.position} IS NOT NULL) AND (${table.removedAt} IS NULL) = (${table.removedBy} IS NULL) AND (${table.objectDeletedAt} IS NULL OR ${table.removedAt} IS NOT NULL)`
    ),
    pgPolicy("platform_entry_art_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("platform_entry_art_admin_owner_insert", {
      for: "insert",
      to: ownerRole,
      withCheck: sql`true`,
    }),
    pgPolicy("platform_entry_art_admin_owner_update", {
      for: "update",
      to: ownerRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ]
).enableRLS();

/**
 * The version of the set of entry pictures: one row, bumped by every command that changes what the visitor can see
 * (add, reorder, remove). It serializes the commands (the row is locked first), lets two operators know that the
 * other one changed the set (`entry_art_stale`) and is what the public manifest carries. Seeded by the migration;
 * the Admin owner can read and update it, never insert or delete.
 */
export const platformEntryArtState = pgTable(
  "platform_entry_art_state",
  {
    singleton: boolean("singleton").default(true).primaryKey(),
    version: bigint("version", { mode: "number" }).default(0).notNull(),
  },
  (table) => [
    check("platform_entry_art_state_singleton", sql`${table.singleton}`),
    check("platform_entry_art_state_version", sql`${table.version} >= 0`),
    pgPolicy("platform_entry_art_state_admin_owner_select", {
      for: "select",
      to: ownerRole,
      using: sql`true`,
    }),
    pgPolicy("platform_entry_art_state_admin_owner_update", {
      for: "update",
      to: ownerRole,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ]
).enableRLS();
