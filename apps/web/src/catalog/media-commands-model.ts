import { MAX_MEDIA_INPUT_BYTES } from "@polaris/domain/catalog/media";
import { MediaUploadHttpError } from "../lib/media-upload";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";

/** Where a media failure happened; the same server code reads differently in each. */
export type MediaFailureContext =
  | "list"
  | "prepare"
  | "remove"
  | "reorder"
  | "upload";

export type MoveDirection = "earlier" | "later";

/**
 * The whole new order after moving the image at `index` one place, or null
 * when it is already at that end (or the index is not in the list).
 */
export function movedAssetOrder(
  assetIds: readonly string[],
  index: number,
  direction: MoveDirection
): string[] | null {
  const target = direction === "earlier" ? index - 1 : index + 1;
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= assetIds.length ||
    target < 0 ||
    target >= assetIds.length
  ) {
    return null;
  }
  const next = [...assetIds];
  const [moved] = next.splice(index, 1);
  if (moved === undefined) {
    return null;
  }
  next.splice(target, 0, moved);
  return next;
}

export interface ImageActionAvailability {
  moveEarlier: boolean;
  moveLater: boolean;
  remove: boolean;
  replace: boolean;
}

/**
 * Which actions of the image at `index` can be used. While any command runs
 * (`busy`), none can: commands never overlap. The ends of the list cannot move
 * further out.
 */
export function imageActionAvailability(input: {
  busy: boolean;
  count: number;
  index: number;
}): ImageActionAvailability {
  const { busy, count, index } = input;
  return {
    moveEarlier: !busy && index > 0,
    moveLater: !busy && index < count - 1,
    remove: !busy,
    replace: !busy,
  };
}

/** Accessible name of an action on the image at the 0-based `index`. */
export function imageActionLabel(
  action: "moveEarlier" | "moveLater" | "remove" | "replace",
  index: number
): string {
  const position = index + 1;
  switch (action) {
    case "moveEarlier":
      return `Mover imagem ${position} para antes`;
    case "moveLater":
      return `Mover imagem ${position} para depois`;
    case "remove":
      return `Remover imagem ${position}`;
    default:
      return `Substituir imagem ${position}`;
  }
}

export function removeConfirmationText(input: {
  position: number;
  variantCount: number;
}): string {
  const variants =
    input.variantCount > 0
      ? " As variantes que a usam deixam de mostrá-la."
      : "";
  return `Remover a imagem ${input.position}? Ela sai do produto e isso libera um lugar para imagens no plano.${variants} Para voltar a usá-la, será preciso enviar o arquivo de novo.`;
}

export function replaceConfirmationText(input: {
  position: number;
  variantCount: number;
}): string {
  const variants =
    input.variantCount > 0
      ? " As variantes que a usam deixam de mostrá-la."
      : "";
  return `Substituir a imagem ${input.position}? Ela é removida do produto agora, para abrir lugar à nova, e você escolhe o arquivo em seguida.${variants} Se você desistir ou o envio falhar, o produto fica com uma imagem a menos.`;
}

export function movedNotice(input: { from: number; to: number }): string {
  return `Imagem ${input.from} movida para a posição ${input.to}.`;
}

export function removedNotice(removed: boolean, position: number): string {
  return removed
    ? `Imagem ${position} removida do produto. Um lugar foi liberado no plano.`
    : "Esta imagem já tinha sido removida. A lista foi atualizada.";
}

export const replacementPendingText =
  "A imagem anterior foi removida. Escolha o novo arquivo e envie; enquanto isso, o produto tem uma imagem a menos. A nova imagem entra no fim da lista e pode ser movida depois.";

/**
 * Said in the panel while the thumbnails are on: the image in the first position is the capa, drawn in a square box,
 * so a very wide or very tall picture shows its centre only.
 */
export const COVER_NOTICE =
  "A primeira imagem é a capa e aparece em Produtos, na Venda e no Estoque. Na miniatura quadrada, aparece o centro da imagem.";

export const replacementAbandonedText =
  "Substituição cancelada. A imagem anterior já foi removida, então o produto ficou com uma imagem a menos.";

export const replacementDoneText =
  "Imagem substituída. A nova imagem entrou no fim da lista; use Para antes e Para depois para ajustar a posição.";

const networkMessage =
  "Sem conexão. Tente novamente quando a conexão voltar; repetir é seguro.";

export interface MediaFailure {
  /** The plan's limit that refused the image (corte 1.6, L2 and L3): the way to the Pro goes with the text. */
  limit?: "images" | "productImages";
  message: string;
  /** The list on screen may be out of date: fetch it again. */
  reloadList: boolean;
}

function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError;
}

function defaultMessage(context: MediaFailureContext): string {
  switch (context) {
    case "list":
      return "Não foi possível carregar as imagens. Tente novamente.";
    case "remove":
      return "Não foi possível remover a imagem. Tente novamente.";
    case "reorder":
      return "Não foi possível mudar a ordem das imagens. Tente novamente.";
    case "upload":
      return "Não foi possível carregar a imagem. Tente novamente.";
    default:
      return "Não foi possível preparar a imagem. Escolha outro arquivo e tente novamente.";
  }
}

/** What did not happen when the session is over; the session notice says the rest. */
function sessionEndedMessage(context: MediaFailureContext): string {
  switch (context) {
    case "list":
      return "Não foi possível carregar as imagens.";
    case "remove":
      return "A imagem não foi removida.";
    case "reorder":
      return "A ordem das imagens não foi alterada.";
    case "upload":
      return "A foto não foi enviada.";
    default:
      return "A foto não foi preparada.";
  }
}

/** True when the media request was refused for lack of a session (the shell then offers "Entrar de novo"). */
export function isMediaSessionEnded(error: unknown): boolean {
  return (
    error instanceof MediaUploadHttpError &&
    (error.status === 401 || error.code === "session_required")
  );
}

/** True when the media request waits for the legal acceptance (the shell then shows the fixed notice with `/aceite`). */
export function isMediaLegalAcceptanceRequired(error: unknown): boolean {
  return (
    error instanceof MediaUploadHttpError &&
    error.code === "legal_acceptance_required"
  );
}

/** True when the server says the product or the image no longer exists (the item is gone, not just the list stale). */
export function isMediaItemGone(error: unknown): boolean {
  return error instanceof MediaUploadHttpError && error.code === "not_found";
}

function codeMessage(code: string): MediaFailure | null {
  switch (code) {
    case "legal_acceptance_required":
      return {
        message:
          "Para continuar, leia e aceite os termos de uso e a política de privacidade.",
        reloadList: false,
      };
    case "forbidden":
    case "tenant_access_denied":
      return {
        message: "Sua conta não tem permissão para alterar este produto.",
        reloadList: false,
      };
    case "invalid_media_order":
      return {
        message:
          "A lista de imagens mudou em outro lugar. Recarregamos a lista; confira a ordem e tente novamente.",
        reloadList: true,
      };
    case "not_found":
      return {
        message:
          "Este produto ou esta imagem não foi encontrado. Recarregamos a lista.",
        reloadList: true,
      };
    case "product_media_limit":
      return {
        message:
          "Este produto já tem o máximo de imagens. Remova uma imagem para liberar um lugar e envie de novo.",
        reloadList: true,
      };
    case "media_transform_quota_exceeded":
      return {
        message:
          "O envio de imagens está pausado: o limite mensal de processamento de imagens foi atingido. Nada foi perdido; tente novamente no início do próximo mês.",
        reloadList: false,
      };
    case "media_image_too_large":
      return {
        message: MEDIA_IMAGE_TOO_LARGE_TEXT,
        reloadList: false,
      };
    case "unsupported_media_image":
      return {
        message: "O arquivo não é uma imagem JPEG, PNG ou WebP válida.",
        reloadList: false,
      };
    case "invalid_media_crop":
      return {
        message:
          "A área de recorte não é válida. Ajuste a seleção e tente novamente.",
        reloadList: false,
      };
    case "media_upload_command_conflict":
      return {
        message:
          "A tentativa de envio mudou. Selecione a imagem de novo e tente novamente.",
        reloadList: false,
      };
    case "media_processing_unavailable":
      return {
        message:
          "O processamento de imagens está indisponível. Tente novamente.",
        reloadList: false,
      };
    default:
      return null;
  }
}

/**
 * What the refusal says when the list could not be read again: the two texts that promise a reloaded list drop that
 * promise. Null for the refusals whose text does not mention the reading.
 */
export function unreadRefusalMessage(error: unknown): string | null {
  if (!(error instanceof MediaUploadHttpError)) {
    return null;
  }
  switch (error.code) {
    case "invalid_media_order":
      return "A lista de imagens mudou em outro lugar. Confira a ordem e tente novamente.";
    case "not_found":
      return "Este produto ou esta imagem não foi encontrado.";
    default:
      return null;
  }
}

/** Shown for the browser's own size refusal and for the Worker's `media_image_too_large`, so the limit reads the same. */
export const MEDIA_IMAGE_TOO_LARGE_TEXT = `A imagem original ultrapassa ${MAX_MEDIA_INPUT_BYTES / 1_000_000} MB. Escolha um arquivo menor.`;

/** The plan's limit of the images of the store (L2 of the corte 1.6). */
export const STORE_IMAGES_LIMIT_REACHED =
  "Seu plano chegou ao limite de imagens da loja. Remova uma imagem para liberar um lugar e envie de novo.";

/** The plan's limit of the images of one product (L3): only an image of this product frees its place. */
export const PRODUCT_IMAGES_LIMIT_REACHED =
  "Este produto chegou ao limite de imagens do seu plano. Remova uma imagem dele para liberar um lugar e envie de novo.";

/**
 * The plan's limit, told apart by the `limit` the Worker sends: the product's own (`images.per_product.max`) or the
 * store's (`images.active.max`, and a refusal that names none, as before).
 */
function limitFailure(limit: string | null): MediaFailure {
  return limit === "images.per_product.max"
    ? {
        limit: "productImages",
        message: PRODUCT_IMAGES_LIMIT_REACHED,
        reloadList: true,
      }
    : {
        limit: "images",
        message: STORE_IMAGES_LIMIT_REACHED,
        reloadList: true,
      };
}

/**
 * Removing or reordering that met a 5xx with no reason of its own may have been saved before the failure, so the text
 * never says it was not and the list is read again. Sending an image carries a repeat key and is not in doubt.
 */
function isWriteInDoubt(
  context: MediaFailureContext,
  error: MediaUploadHttpError
): boolean {
  return (context === "remove" || context === "reorder") && error.status >= 500;
}

/**
 * Turns a failed media request into text for the person, never a raw code.
 * Errors that are not HTTP failures from the media client (domain checks on the
 * file) are the caller's to describe; here they fall to the context default.
 */
export function describeMediaFailure(
  context: MediaFailureContext,
  error: unknown
): MediaFailure {
  if (isMediaSessionEnded(error)) {
    return { message: sessionEndedMessage(context), reloadList: false };
  }
  if (error instanceof MediaUploadHttpError) {
    if (error.code === "entitlement_limit_reached") {
      return limitFailure(error.limit);
    }
    const known = codeMessage(error.code);
    if (known) {
      return known;
    }
    if (isWriteInDoubt(context, error)) {
      return { message: CHANGE_FAULT_UNKNOWN, reloadList: true };
    }
    return { message: defaultMessage(context), reloadList: false };
  }
  if (context !== "prepare" && isNetworkFailure(error)) {
    return { message: networkMessage, reloadList: false };
  }
  return { message: defaultMessage(context), reloadList: false };
}
