import { formatQuantity } from "../../lib/format";
import { OUTBOX_MAX_PENDING } from "./command";
import type { OutboxFullError } from "./outbox";

/**
 * Read by the error's name, not by `instanceof`: the product refusal texts load this module from the delete hook,
 * which must not load the queue class.
 */
export function isOutboxFull(error: unknown): error is OutboxFullError {
  return error instanceof Error && error.name === "OutboxFullError";
}

export const OUTBOX_FULL_TEXT = `Este aparelho já tem ${formatQuantity(OUTBOX_MAX_PENDING)} alterações esperando envio, o máximo. Elas seguem quando houver conexão; se houver recusadas em Pendências, resolva-as. Depois, tente novamente. Nada foi guardado.`;

/**
 * From here the chip warns that the queue is close to the limit: nine tenths of it, so it follows the limit if it changes
 * and leaves room for days of work.
 */
export const OUTBOX_NEAR_LIMIT = (OUTBOX_MAX_PENDING * 9) / 10;
