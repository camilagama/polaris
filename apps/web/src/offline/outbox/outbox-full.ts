import { formatQuantity } from "../../lib/format";
import { OUTBOX_MAX_PENDING } from "./command";
import { OutboxFullError } from "./outbox";

export function isOutboxFull(error: unknown): error is OutboxFullError {
  return error instanceof OutboxFullError;
}

export const OUTBOX_FULL_TEXT = `Este aparelho já guarda ${formatQuantity(OUTBOX_MAX_PENDING)} envios pendentes, o máximo. Conecte-se para enviar os pendentes e resolva as recusas em Pendências; depois tente de novo. Nada foi guardado.`;
