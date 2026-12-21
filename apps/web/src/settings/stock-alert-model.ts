const WHOLE_NUMBER = /^\d+$/;

const MIN_LOW_STOCK = 1;
const MAX_LOW_STOCK = 9999;

export const STOCK_ALERT_LABEL = "Avisar quando restarem até";
export const STOCK_ALERT_HINT = "Deixe vazio para não avisar.";
export const STOCK_ALERT_ERROR =
  "Informe um número inteiro de 1 a 9999, ou deixe vazio para não avisar.";
export const STOCK_ALERT_OFF_NOTICE = "Aviso desligado.";

export type ThresholdParse = { ok: true; value: number | null } | { ok: false };

/** What was typed: empty is the warning off, otherwise only whole digits from 1 to 9999. */
export function parseThreshold(text: string): ThresholdParse {
  const typed = text.trim();
  if (typed === "") {
    return { ok: true, value: null };
  }
  if (!WHOLE_NUMBER.test(typed)) {
    return { ok: false };
  }
  const value = Number(typed);
  return value >= MIN_LOW_STOCK && value <= MAX_LOW_STOCK
    ? { ok: true, value }
    : { ok: false };
}

/** The text of the field for a saved limit; the warning off is an empty field. */
export function thresholdText(value: number | null): string {
  return value === null ? "" : String(value);
}

/** The word beside the field: "unidade" for 1 and "unidades" for any other text, typed or not. */
export function unitWord(text: string): "unidade" | "unidades" {
  const parsed = parseThreshold(text);
  return parsed.ok && parsed.value === 1 ? "unidade" : "unidades";
}

/** What saving said, by the limit the server kept. */
export function savedNotice(value: number | null): string {
  if (value === null) {
    return STOCK_ALERT_OFF_NOTICE;
  }
  return `Aviso ligado: variantes com até ${value} ${value === 1 ? "unidade" : "unidades"} aparecem como Baixo.`;
}
