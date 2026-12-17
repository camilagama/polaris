import {
  MAX_PUBLIC_DESCRIPTION_LENGTH,
  MAX_PUBLIC_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
} from "@polaris/domain/catalog/public-catalog";
import {
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  isServerFault,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";

export type PublicCatalogAction = "load" | "products" | "profile" | "switch";

/** The fields of the profile form that can carry their own error. */
export type ProfileField =
  | "description"
  | "instagram"
  | "publicName"
  | "slug"
  | "whatsapp";

/** A refusal that belongs to one field of the form: its text goes under the field. */
export interface ProfileFieldError {
  field: ProfileField;
  message: string;
}

const FIELD_OF_REASON: Readonly<Record<string, ProfileField>> = {
  invalid_description: "description",
  invalid_instagram: "instagram",
  invalid_name: "publicName",
  invalid_slug: "slug",
  invalid_whatsapp: "whatsapp",
  public_catalog_slug_taken: "slug",
  reserved_slug: "slug",
};

const REFUSALS: Readonly<Record<string, string>> = {
  invalid_description: `A descrição pode ter no máximo ${MAX_PUBLIC_DESCRIPTION_LENGTH} caracteres e não aceita caracteres ocultos.`,
  invalid_instagram:
    "Use só o nome do Instagram (letras minúsculas, números, ponto e sublinhado, até 30 caracteres), sem o @.",
  invalid_name: `Informe o nome público (até ${MAX_PUBLIC_NAME_LENGTH} caracteres, sem caracteres ocultos).`,
  invalid_slug: `O endereço precisa ter de ${MIN_SLUG_LENGTH} a ${MAX_SLUG_LENGTH} caracteres: letras minúsculas, números e hífens, sem hífen no começo nem no fim.`,
  invalid_whatsapp:
    "Informe o WhatsApp com DDD (e o código do país, se quiser): de 10 a 15 números.",
  reserved_slug: "Este endereço é reservado. Escolha outro.",
};

/** The text of a refusal of the profile, by the reason the server (or the domain check) gives. */
export function profileRefusalText(reason: string): string | undefined {
  return REFUSALS[reason];
}

/** A 503 of a read keeps its text; a direct write may have been saved, so it never invites a second try. */
function unavailableMessage(action: PublicCatalogAction): string {
  return action === "load"
    ? "O catálogo público está temporariamente indisponível. Tente novamente."
    : CHANGE_FAULT_UNKNOWN;
}

function fallback(action: PublicCatalogAction): string {
  if (action === "load") {
    return "Não foi possível carregar o catálogo público. Tente novamente.";
  }
  return CHANGE_FAILED_TEXT;
}

/**
 * The field a refused save is about, with the text for it (U-48), or null when the refusal is not about one
 * field (the plan, the version, the connection). The same reasons the server answers with.
 */
export function profileFieldError(error: unknown): ProfileFieldError | null {
  const reason = rpcErrorReason(error);
  const field = reason ? FIELD_OF_REASON[reason] : undefined;
  if (!(reason && field)) {
    return null;
  }
  const code = rpcErrorCode(error);
  if (code !== "BAD_REQUEST" && code !== "CONFLICT") {
    return null;
  }
  return { field, message: publicCatalogErrorMessage(error, "profile") };
}

const PRODUCT_UNAVAILABLE_TEXT =
  "Algum produto já não está disponível (arquivado ou removido).";

/** The refusal that says the list changed under the person: the text depends on whether the list was read again. */
export function isProductUnavailableRefusal(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    rpcErrorReason(error) === "public_catalog_product_unavailable"
  );
}

/**
 * Portuguese text for a failed public catalog request. `read` tells whether the list was read again after the
 * refusal: only then may the text say it was updated.
 */
export function publicCatalogErrorMessage(
  error: unknown,
  action: PublicCatalogAction,
  read = true
): string {
  const common = commonFailureMessage(
    error,
    action === "load" ? "o catálogo público" : undefined,
    { directWrite: action !== "load" }
  );
  if (common !== undefined) {
    return common;
  }
  if (action !== "load" && isServerFault(error)) {
    return CHANGE_FAULT_UNKNOWN;
  }
  return publicCatalogRefusalMessage(error, action, read);
}

function conflictText(reason: string, read: boolean): string | undefined {
  switch (reason) {
    case "entitlement_denied":
      return "O catálogo público não está incluído no plano atual. Seus dados ficam guardados e voltam a valer quando o plano incluir.";
    case "public_catalog_slug_taken":
      return "Este endereço já está em uso por outra loja. Escolha outro.";
    case "public_catalog_version_conflict":
      return "O perfil mudou em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
    case "public_catalog_profile_missing":
      return "Salve o perfil público antes de ligar o catálogo.";
    case "public_catalog_product_unavailable":
      return read
        ? `${PRODUCT_UNAVAILABLE_TEXT} A lista foi atualizada.`
        : PRODUCT_UNAVAILABLE_TEXT;
    default:
      return undefined;
  }
}

function publicCatalogRefusalMessage(
  error: unknown,
  action: PublicCatalogAction,
  read: boolean
): string {
  const code = rpcErrorCode(error);
  const reason = rpcErrorReason(error);
  if (code === "UNAUTHORIZED") {
    return action === "load"
      ? "Não foi possível carregar o catálogo público."
      : "A alteração do catálogo público não foi salva.";
  }
  if (code === "FORBIDDEN") {
    return "Sua conta não pode mexer no catálogo público desta loja.";
  }
  if (code === "BAD_REQUEST") {
    return (reason && REFUSALS[reason]) ?? "Confira os dados informados.";
  }
  if (code === "CONFLICT" && reason) {
    const text = conflictText(reason, read);
    if (text) {
      return text;
    }
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return unavailableMessage(action);
  }
  return fallback(action);
}
