import type { PublicCatalogProfileReadModel } from "@polaris/contracts";
import {
  InvalidPublicCatalogProfileError,
  MAX_SLUG_LENGTH,
  normalizePublicProfile,
} from "@polaris/domain/catalog/public-catalog";
import { foldText } from "../lib/fold-text";
import { withoutTrailingSlashes } from "../lib/pathname";
import {
  type ProfileFieldError,
  profileRefusalText,
} from "./public-catalog-errors";

/** What the organization is typing into its public profile. */
export interface PublicProfileDraft {
  description: string;
  instagram: string;
  publicName: string;
  slug: string;
  whatsapp: string;
}

/** The server takes at most this many products in one call. */
const PUBLICATION_BATCH_SIZE = 200;

const NOT_ALLOWED_IN_SLUG = /[^a-z0-9]+/g;
const EDGE_HYPHENS = /^-+|-+$/g;
// what the server also takes out of a WhatsApp number before it counts the digits (the domain's own list)
const WHATSAPP_FORMATTING = /[\s()+.-]/g;
const ONLY_DIGITS = /^\d+$/;
// the server drops one "@" from the start of an Instagram and lowercases it before checking
const LEADING_AT = /^@/;
const BRAZIL_CODE = "55";

/** The server refuses a WhatsApp or Instagram longer than this when it saves the profile. */
export const MAX_PUBLIC_CONTACT_LENGTH = 100;

export const blankProfileDraft: PublicProfileDraft = {
  description: "",
  instagram: "",
  publicName: "",
  slug: "",
  whatsapp: "",
};

/**
 * A saved WhatsApp number as the field shows it, the way its own example is written: "(11) 91234-5678", with "+55 " in
 * front when the country code was saved too. The server keeps only digits; what is not the shape of a Brazilian number
 * (10 or 11 digits after the code) is shown as it was saved.
 */
export function formatWhatsapp(saved: string): string {
  const digits = saved.replace(WHATSAPP_FORMATTING, "");
  if (!ONLY_DIGITS.test(digits)) {
    return saved;
  }
  const withCode =
    digits.startsWith(BRAZIL_CODE) &&
    (digits.length === 12 || digits.length === 13);
  const national = withCode ? digits.slice(BRAZIL_CODE.length) : digits;
  if (national.length !== 10 && national.length !== 11) {
    return saved;
  }
  const rest = national.slice(2);
  const cut = rest.length - 4;
  const code = withCode ? `+${BRAZIL_CODE} ` : "";
  return `${code}(${national.slice(0, 2)}) ${rest.slice(0, cut)}-${rest.slice(cut)}`;
}

export function draftFromProfile(
  profile: PublicCatalogProfileReadModel | null
): PublicProfileDraft {
  return profile
    ? {
        description: profile.description ?? "",
        instagram: profile.instagram ?? "",
        publicName: profile.publicName,
        slug: profile.slug,
        whatsapp: formatWhatsapp(profile.whatsapp ?? ""),
      }
    : blankProfileDraft;
}

/** A first suggestion for the address from the public name: lowercase, no accents, hyphens. */
export function slugFromName(name: string): string {
  const slug = foldText(name)
    .replace(NOT_ALLOWED_IN_SLUG, "-")
    .replace(EDGE_HYPHENS, "")
    .slice(0, MAX_SLUG_LENGTH);
  return slug.replace(EDGE_HYPHENS, "");
}

/** The address a visitor opens, or null while the origin is not configured. */
export function publicUrl(origin: string | null, slug: string): string | null {
  return origin ? `${withoutTrailingSlashes(origin)}/${slug}` : null;
}

function blankToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** The request for the server: blank optional fields are not sent, the rest is the server's to validate. */
export function profileRequest(
  draft: PublicProfileDraft,
  expectedVersion: number | undefined
) {
  return {
    description: blankToNull(draft.description),
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
    instagram: blankToNull(draft.instagram),
    publicName: draft.publicName.trim(),
    slug: draft.slug.trim().toLowerCase(),
    whatsapp: blankToNull(draft.whatsapp),
  };
}

/**
 * The Instagram the server would keep: trimmed, one leading "@" dropped, lowercase. A lone "@" stays as typed: the server
 * refuses it, so the screen lets it be sent so the refusal can say why, instead of looking like nothing changed.
 */
function instagramValue(text: string): string {
  const trimmed = text.trim();
  return trimmed === "@"
    ? trimmed
    : trimmed.replace(LEADING_AT, "").toLowerCase();
}

/** True when the draft differs from what is saved (a blank draft against no profile is not a change). */
export function hasProfileChanges(
  draft: PublicProfileDraft,
  profile: PublicCatalogProfileReadModel | null
): boolean {
  const saved = draftFromProfile(profile);
  return (
    draft.description.trim() !== saved.description ||
    instagramValue(draft.instagram) !== saved.instagram ||
    draft.publicName.trim() !== saved.publicName ||
    draft.slug.trim().toLowerCase() !== saved.slug ||
    // the same number with other marks (spaces, dashes) is not a change: the server drops them
    draft.whatsapp.trim().replace(WHATSAPP_FORMATTING, "") !==
      saved.whatsapp.replace(WHATSAPP_FORMATTING, "")
  );
}

/** Splits ids into calls the server accepts. */
export function inBatches<T>(
  items: readonly T[],
  size = PUBLICATION_BATCH_SIZE
) {
  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    batches.push(items.slice(start, start + size));
  }
  return batches;
}

export type CatalogVisibility = "live" | "off" | "waiting-plan";

/**
 * What a visitor can see right now: the organization's switch is on and the plan
 * includes the catalog. A profile that is switched on while the plan does not
 * include it is kept, and says so.
 */
export function visibilityOf(input: {
  enabled: boolean;
  profile: PublicCatalogProfileReadModel | null;
}): CatalogVisibility {
  if (!input.profile?.published) {
    return "off";
  }
  return input.enabled ? "live" : "waiting-plan";
}

const FIELD_OF_REFUSAL = {
  invalid_description: "description",
  invalid_instagram: "instagram",
  invalid_name: "publicName",
  invalid_slug: "slug",
  invalid_whatsapp: "whatsapp",
  reserved_slug: "slug",
} as const;

/**
 * The same check the server runs (the domain's own), before anything is sent: a refused address or name is
 * said under its field without a round trip, and what was typed is never touched (U-48). The server stays
 * the authority; a refusal only it can give (the address is taken) comes back and is shown the same way.
 */
export function profileDraftProblem(
  draft: PublicProfileDraft
): ProfileFieldError | null {
  try {
    normalizePublicProfile(profileRequest(draft, undefined));
    return null;
  } catch (error) {
    if (error instanceof InvalidPublicCatalogProfileError) {
      return {
        field: FIELD_OF_REFUSAL[error.code],
        message:
          profileRefusalText(error.code) ?? "Confira os dados informados.",
      };
    }
    throw error;
  }
}
