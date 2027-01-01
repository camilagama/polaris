import type {
  InventoryBalanceReadModel,
  PolarisRpcClient,
} from "@polaris/contracts";
import { MAX_INVENTORY_QUANTITY } from "@polaris/domain/inventory/inventory";
import {
  calculateMovingAverageCost,
  MAX_INVENTORY_COST_INTEGER_DIGITS,
} from "@polaris/domain/inventory/inventory-cost";
import { normalizeInventoryCountInput } from "@polaris/domain/inventory/inventory-count";
import { normalizeReceiveStockInput } from "@polaris/domain/inventory/receive-stock";
import {
  MAX_WRITE_OFF_REASON_NOTE_CODE_POINTS,
  normalizeWriteOffStockInput,
  type WriteOffReasonCode,
} from "@polaris/domain/inventory/write-off-stock";
import { DecimalAmount } from "@polaris/domain/money/money";
import { ATTEMPT_REUSED_TEXT } from "../lib/attempt-reused-text";
import { isCalendarDate } from "../lib/dates";
import {
  formatBrlAmount,
  formatBrlCents,
  formatCalendarDate,
  formatQuantity,
  withoutThousandsDots,
} from "../lib/format";
import { UNKNOWN_REASON_TEXT } from "../lib/reason-text";
import {
  isDefiniteRpcRejection,
  legalAcceptanceMessage,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { trimmedCodePoints } from "../lib/trimmed-length";
import { isDraftChanged } from "../lib/unsent-work";
import { isOutboxFull, OUTBOX_FULL_TEXT } from "../offline/outbox/outbox-full";
import {
  itemName,
  retarget,
  type StockTarget,
  targetMovementText,
  unitsText,
} from "./stock-target";

type ReceiveInput = Parameters<
  PolarisRpcClient["inventory"]["receiveStock"]
>[0];
type CountInput = Parameters<
  PolarisRpcClient["inventory"]["inventoryCount"]
>[0];
type WriteOffInput = Parameters<
  PolarisRpcClient["inventory"]["writeOffStock"]
>[0];

/** Every stock command answers with the authoritative balance. */
export interface StockResult {
  balance: InventoryBalanceReadModel;
  replayed: boolean;
}

/** `cost` is a count with the balance as read and a valuation cost: it sets the unknown cost and leaves the quantity. */
export type StockAction = "cost" | "count" | "receive" | "write_off";

const STOCK_ACTIONS: readonly StockAction[] = ["receive", "count", "write_off"];

export function isStockAction(value: string | undefined): value is StockAction {
  return value === "cost" || STOCK_ACTIONS.some((action) => action === value);
}

interface ActionLabels {
  confirm: string;
  /** Gender ending of `noun`, for the participles that agree with it. */
  ending: "a" | "o";
  noun: string;
  title: string;
  /** The short button label on a row. */
  trigger: string;
}

export const STOCK_ACTION_LABELS: Readonly<Record<StockAction, ActionLabels>> =
  {
    cost: {
      confirm: "Confirmar custo",
      ending: "o",
      noun: "o custo",
      title: "Informar custo",
      trigger: "Informar custo",
    },
    count: {
      confirm: "Confirmar contagem",
      ending: "a",
      noun: "a contagem",
      title: "Contar estoque",
      trigger: "Contar",
    },
    receive: {
      confirm: "Confirmar recebimento",
      ending: "o",
      noun: "o recebimento",
      title: "Receber estoque",
      trigger: "Receber",
    },
    write_off: {
      confirm: "Confirmar baixa",
      ending: "a",
      noun: "a baixa",
      title: "Baixar estoque",
      trigger: "Baixar",
    },
  };

export const WRITE_OFF_REASONS: ReadonlyArray<
  readonly [WriteOffReasonCode, string]
> = [
  ["damaged", "Avariado"],
  ["expired", "Vencido"],
  ["lost", "Perdido ou extraviado"],
  ["stolen", "Furtado ou roubado"],
  ["internal_use", "Uso interno"],
  ["other", "Outro (descreva)"],
];

const reasonLabels = new Map<string, string>(WRITE_OFF_REASONS);

export function writeOffReasonLabel(code: string): string {
  return reasonLabels.get(code) ?? UNKNOWN_REASON_TEXT;
}

/* -------------------------------------------------------------------------- */
/* Drafts                                                                     */
/* -------------------------------------------------------------------------- */

export type StockFieldName =
  | "occurredOn"
  | "physicalQuantity"
  | "quantity"
  | "reasonCode"
  | "reasonNote"
  | "unitCost"
  | "valuationUnitCost";

export type StockDraft =
  | {
      action: "cost";
      valuationUnitCost: string;
    }
  | {
      action: "count";
      occurredOn: string;
      physicalQuantity: string;
      valuationUnitCost: string;
    }
  | {
      action: "receive";
      occurredOn: string;
      quantity: string;
      unitCost: string;
    }
  | {
      action: "write_off";
      occurredOn: string;
      quantity: string;
      reasonCode: WriteOffReasonCode | "";
      reasonNote: string;
    };

/** The order the form shows fields in; the first invalid one gets focus. */
export const STOCK_FIELD_ORDER: Readonly<
  Record<StockAction, readonly StockFieldName[]>
> = {
  cost: ["valuationUnitCost"],
  count: ["physicalQuantity", "valuationUnitCost", "occurredOn"],
  receive: ["quantity", "unitCost", "occurredOn"],
  write_off: ["quantity", "reasonCode", "reasonNote", "occurredOn"],
};

function initialStockDraft(action: StockAction, today: string): StockDraft {
  switch (action) {
    case "receive":
      return { action, occurredOn: today, quantity: "1", unitCost: "" };
    case "cost":
      return { action, valuationUnitCost: "" };
    case "count":
      return {
        action,
        occurredOn: today,
        physicalQuantity: "",
        valuationUnitCost: "",
      };
    default:
      return {
        action,
        occurredOn: today,
        quantity: "1",
        reasonCode: "",
        reasonNote: "",
      };
  }
}

/* -------------------------------------------------------------------------- */
/* Field parsing                                                              */
/* -------------------------------------------------------------------------- */

type FieldParse<T> =
  | { kind: "empty" }
  | { kind: "invalid" }
  | { kind: "too_large" }
  | { kind: "thousands_separator" }
  | { kind: "ok"; value: T };

const wholeNumberPattern = /^\d{1,10}$/;
export const COST_DECIMAL_PLACES = 6;
export const COST_TEXT_INVALID = `Use um valor em reais, com até ${COST_DECIMAL_PLACES} casas decimais. Ex.: 12,34.`;
const COST_TEXT_THOUSANDS = "Digite sem ponto de milhar. Ex.: 1234,50.";
const POSITIVE_WHOLE_TEXT = "Use um número inteiro maior que zero.";
const BALANCE_AFTER_LABEL = "Saldo depois";
const MAX_COST_WHOLE_TEXT = formatQuantity(
  BigInt("9".repeat(MAX_INVENTORY_COST_INTEGER_DIGITS))
);
export const COST_TEXT_TOO_LARGE = `O custo de cada unidade pode ir até R$ ${MAX_COST_WHOLE_TEXT}.`;
// Uma posição acima do maior texto válido (inteiros, pontos de milhar, vírgula e casas).
const COST_TEXT_SLACK = 1;
const COST_TEXT_GROUP_DOTS = Math.floor(MAX_INVENTORY_COST_INTEGER_DIGITS / 3);
const unitCostPattern = new RegExp(
  `^(\\d+)(?:\\.(\\d{1,${COST_DECIMAL_PLACES}}))?$`
);
const groupedThousandsPattern =
  /^\d{1,3}(?:\.\d{3})+,\d+$|^\d{1,3}(?:\.\d{3}){2,}$|^[1-9]\d{0,2}\.\d{3}$/;
const leadingZerosPattern = /^0+(?=\d)/;

export const MAX_COST_TEXT_LENGTH =
  MAX_INVENTORY_COST_INTEGER_DIGITS +
  COST_TEXT_GROUP_DOTS +
  1 +
  COST_DECIMAL_PLACES +
  COST_TEXT_SLACK;

function parseWholeNumber(text: string, minimum: number): FieldParse<number> {
  const trimmed = text.trim();
  if (trimmed === "") {
    return { kind: "empty" };
  }
  if (!wholeNumberPattern.test(trimmed)) {
    return { kind: "invalid" };
  }
  const value = Number(trimmed);
  if (value < minimum) {
    return { kind: "invalid" };
  }
  return value > MAX_INVENTORY_QUANTITY
    ? { kind: "too_large" }
    : { kind: "ok", value };
}

/**
 * The quantity after one tap of the − or + of the stepper, or null when that tap is not possible (below the
 * minimum, above the limit of a variant, or a text that is not a whole number, which the person fixes by
 * typing). An empty field starts at 1.
 */
export function stepStockQuantity(
  text: string,
  step: 1 | -1,
  minimum: number
): string | null {
  const parsed = parseWholeNumber(text, 0);
  if (parsed.kind === "empty") {
    return step === 1 ? "1" : null;
  }
  if (parsed.kind !== "ok") {
    return null;
  }
  const next = parsed.value + step;
  return next < minimum || next > MAX_INVENTORY_QUANTITY ? null : String(next);
}

/**
 * A BRL unit cost with up to six decimals; a comma or a dot is the separator. Dots at the thousands are taken
 * with a comma ("1.234,50"); without one, "4.500" and "1.234.567" are refused apart: read as a decimal, "4.500"
 * would record a thousandth of the cost. A group of thousands never starts with 0, so "0.125" is a decimal.
 */
export function parseUnitCost(text: string): FieldParse<string> {
  const trimmed = text.trim();
  if (trimmed === "") {
    return { kind: "empty" };
  }
  const plain = withoutThousandsDots(trimmed);
  if (groupedThousandsPattern.test(plain)) {
    return { kind: "thousands_separator" };
  }
  const normalized =
    plain.includes(",") && plain.includes(".")
      ? plain
      : plain.replace(",", ".");
  const match = unitCostPattern.exec(normalized);
  if (!match) {
    return { kind: "invalid" };
  }
  const whole = (match[1] ?? "0").replace(leadingZerosPattern, "");
  if (whole.length > MAX_INVENTORY_COST_INTEGER_DIGITS) {
    return { kind: "too_large" };
  }
  return { kind: "ok", value: match[2] ? `${whole}.${match[2]}` : whole };
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

export type StockCall =
  | { action: "count"; input: CountInput }
  | { action: "receive"; input: ReceiveInput }
  | { action: "write_off"; input: WriteOffInput };

/** What a valid draft would send, before ids are attached. */
type StockBody =
  | {
      action: "cost";
      expectedVersion: number;
      occurredOn: string;
      physicalQuantity: number;
      valuationUnitCost: string;
    }
  | {
      action: "count";
      expectedVersion: number;
      occurredOn: string;
      physicalQuantity: number;
      valuationUnitCost: string | null;
    }
  | {
      action: "receive";
      occurredOn: string;
      quantity: number;
      unitCost: string;
    }
  | {
      action: "write_off";
      occurredOn: string;
      quantity: number;
      reasonCode: WriteOffReasonCode;
      reasonNote: string | null;
    };

export interface StockIssue {
  /** True when the field is simply not filled in yet. */
  empty: boolean;
  field: StockFieldName;
  message: string;
}

export interface StockValidation {
  body: StockBody | null;
  issues: StockIssue[];
}

const MAX_QUANTITY_TEXT = formatQuantity(MAX_INVENTORY_QUANTITY);

const COST_BLOCK_MESSAGE =
  "Antes de receber, informe o custo das unidades que você já tem.";

/**
 * Units on hand whose cost is not known, as read from the server: only then can a cost be informed. Without a
 * connection the device does not know the cost, so it never offers to inform one.
 */
export function canInformCost(target: StockTarget): boolean {
  return (
    target.quantity > 0 &&
    target.movingAverageCost === null &&
    !target.costUnavailable
  );
}

/** The receive panel is blocked because the cost of the units on hand is unknown: it offers to inform it. */
export function receiveNeedsCost(
  action: StockAction,
  target: StockTarget
): boolean {
  return action === "receive" && canInformCost(target);
}

function costActionBlock(target: StockTarget): string | null {
  if (target.costUnavailable) {
    return "Sem conexão. O custo só pode ser informado com conexão.";
  }
  if (target.movingAverageCost !== null) {
    return `Este item já tem custo: ${formatBrlCents(target.movingAverageCost)} por unidade.`;
  }
  if (target.quantity === 0) {
    return "Este item está com saldo 0. Para informar o custo, dê entrada no estoque.";
  }
  return null;
}

/** Why the action cannot be started on this variant, or null when it can. */
export function stockActionBlock(
  action: StockAction,
  target: StockTarget
): string | null {
  if (receiveNeedsCost(action, target)) {
    return COST_BLOCK_MESSAGE;
  }
  if (action === "cost") {
    return costActionBlock(target);
  }
  if (action === "write_off" && target.quantity === 0) {
    return "Não há saldo para baixar: este item está com saldo 0.";
  }
  return null;
}

/** The valuation field exists only while the average cost is unknown. */
export function valuationApplies(target: StockTarget): boolean {
  return target.movingAverageCost === null && !target.costUnavailable;
}

function issue(
  issues: StockIssue[],
  field: StockFieldName,
  message: string,
  empty = false
): void {
  issues.push({ empty, field, message });
}

function validateDate(
  text: string,
  today: string,
  issues: StockIssue[]
): string | null {
  if (text.trim() === "") {
    issue(issues, "occurredOn", "Informe a data.", true);
    return null;
  }
  if (!isCalendarDate(text)) {
    issue(issues, "occurredOn", "Use uma data válida.");
    return null;
  }
  if (text > today) {
    issue(issues, "occurredOn", "A data não pode ser futura.");
    return null;
  }
  return text;
}

function quantityIssue(
  parse: FieldParse<number>,
  field: StockFieldName,
  issues: StockIssue[],
  labels: { empty: string; invalid: string }
): number | null {
  if (parse.kind === "ok") {
    return parse.value;
  }
  if (parse.kind === "empty") {
    issue(issues, field, labels.empty, true);
  } else if (parse.kind === "too_large") {
    issue(issues, field, `O limite é ${MAX_QUANTITY_TEXT} unidades.`);
  } else {
    issue(issues, field, labels.invalid);
  }
  return null;
}

/** The one text of a refused cost, shared by every form that types one; null when the cost is fine or empty. */
export function unitCostRefusalText(parse: FieldParse<string>): string | null {
  switch (parse.kind) {
    case "invalid":
      return COST_TEXT_INVALID;
    case "too_large":
      return COST_TEXT_TOO_LARGE;
    case "thousands_separator":
      return COST_TEXT_THOUSANDS;
    default:
      return null;
  }
}

function costIssue(
  parse: FieldParse<string>,
  field: StockFieldName,
  issues: StockIssue[],
  emptyMessage: string
): string | null {
  if (parse.kind === "ok") {
    return parse.value;
  }
  if (parse.kind === "empty") {
    issue(issues, field, emptyMessage, true);
  } else {
    issue(issues, field, unitCostRefusalText(parse) ?? COST_TEXT_INVALID);
  }
  return null;
}

function validateReceive(
  draft: Extract<StockDraft, { action: "receive" }>,
  target: StockTarget,
  today: string,
  issues: StockIssue[]
): StockBody | null {
  const quantity = quantityIssue(
    parseWholeNumber(draft.quantity, 1),
    "quantity",
    issues,
    {
      empty: "Informe a quantidade recebida.",
      invalid: POSITIVE_WHOLE_TEXT,
    }
  );
  if (
    quantity !== null &&
    target.quantity + quantity > MAX_INVENTORY_QUANTITY
  ) {
    issue(
      issues,
      "quantity",
      `O saldo não pode passar de ${MAX_QUANTITY_TEXT} unidades. O saldo atual é ${formatQuantity(target.quantity)}.`
    );
  }
  const unitCost = costIssue(
    parseUnitCost(draft.unitCost),
    "unitCost",
    issues,
    "Informe o custo de cada unidade: ele é obrigatório em todo recebimento."
  );
  const occurredOn = validateDate(draft.occurredOn, today, issues);
  return issues.length === 0 &&
    quantity !== null &&
    unitCost !== null &&
    occurredOn !== null
    ? { action: "receive", occurredOn, quantity, unitCost }
    : null;
}

function validateCount(
  draft: Extract<StockDraft, { action: "count" }>,
  target: StockTarget,
  today: string,
  issues: StockIssue[]
): StockBody | null {
  const physical = quantityIssue(
    parseWholeNumber(draft.physicalQuantity, 0),
    "physicalQuantity",
    issues,
    {
      empty: "Informe a quantidade contada (use 0 se não há nada).",
      invalid: "Use um número inteiro, 0 ou mais.",
    }
  );
  let valuation: string | null = null;
  const valuationText = draft.valuationUnitCost.trim();
  if (valuationApplies(target) && valuationText !== "") {
    valuation = costIssue(
      parseUnitCost(draft.valuationUnitCost),
      "valuationUnitCost",
      issues,
      ""
    );
    if (valuation !== null && physical === 0) {
      issue(
        issues,
        "valuationUnitCost",
        "O custo de cada unidade só vale com quantidade contada maior que zero."
      );
      valuation = null;
    }
  }
  const occurredOn = validateDate(draft.occurredOn, today, issues);
  return issues.length === 0 && physical !== null && occurredOn !== null
    ? {
        action: "count",
        expectedVersion: target.version,
        occurredOn,
        physicalQuantity: physical,
        valuationUnitCost: valuation,
      }
    : null;
}

function validateCost(
  draft: Extract<StockDraft, { action: "cost" }>,
  target: StockTarget,
  today: string,
  issues: StockIssue[]
): StockBody | null {
  const valuation = costIssue(
    parseUnitCost(draft.valuationUnitCost),
    "valuationUnitCost",
    issues,
    "Informe o custo de cada unidade."
  );
  return issues.length === 0 && valuation !== null
    ? {
        action: "cost",
        expectedVersion: target.version,
        occurredOn: today,
        physicalQuantity: target.quantity,
        valuationUnitCost: valuation,
      }
    : null;
}

function validateWriteOff(
  draft: Extract<StockDraft, { action: "write_off" }>,
  target: StockTarget,
  today: string,
  issues: StockIssue[]
): StockBody | null {
  const quantity = quantityIssue(
    parseWholeNumber(draft.quantity, 1),
    "quantity",
    issues,
    {
      empty: "Informe a quantidade a baixar.",
      invalid: POSITIVE_WHOLE_TEXT,
    }
  );
  const blocked = stockActionBlock("write_off", target) !== null;
  if (!blocked && quantity !== null && quantity > target.quantity) {
    issue(
      issues,
      "quantity",
      `A baixa não pode ser maior que o saldo exibido (${formatQuantity(target.quantity)}). Se o saldo mudou, atualize a lista.`
    );
  }
  if (draft.reasonCode === "") {
    issue(issues, "reasonCode", "Escolha o motivo da baixa.", true);
  }
  const note = draft.reasonNote.trim();
  if (trimmedCodePoints(note) > MAX_WRITE_OFF_REASON_NOTE_CODE_POINTS) {
    issue(
      issues,
      "reasonNote",
      `A observação pode ter até ${MAX_WRITE_OFF_REASON_NOTE_CODE_POINTS} caracteres.`
    );
  } else if (draft.reasonCode === "other" && note === "") {
    issue(issues, "reasonNote", "Descreva o motivo em “Outro”.", true);
  }
  const occurredOn = validateDate(draft.occurredOn, today, issues);
  return issues.length === 0 &&
    !blocked &&
    quantity !== null &&
    draft.reasonCode !== "" &&
    occurredOn !== null
    ? {
        action: "write_off",
        occurredOn,
        quantity,
        reasonCode: draft.reasonCode,
        reasonNote: note === "" ? null : note,
      }
    : null;
}

export function validateStockDraft(
  draft: StockDraft,
  target: StockTarget,
  today: string
): StockValidation {
  const issues: StockIssue[] = [];
  let body: StockBody | null;
  if (draft.action === "receive") {
    body = validateReceive(draft, target, today, issues);
  } else if (draft.action === "cost") {
    body = validateCost(draft, target, today, issues);
  } else if (draft.action === "count") {
    body = validateCount(draft, target, today, issues);
  } else {
    body = validateWriteOff(draft, target, today, issues);
  }
  return { body: issues.length === 0 ? body : null, issues };
}

/** The first field with an issue, in the order the form shows them. */
export function firstInvalidStockField(
  action: StockAction,
  issues: readonly StockIssue[]
): StockFieldName | null {
  return (
    STOCK_FIELD_ORDER[action].find((field) =>
      issues.some((found) => found.field === field)
    ) ?? null
  );
}

/* -------------------------------------------------------------------------- */
/* Summary of the confirmation step                                           */
/* -------------------------------------------------------------------------- */

export interface SummaryLine {
  label: string;
  value: string;
}

function signedUnits(delta: number): string {
  if (delta === 0) {
    return "sem diferença";
  }
  return `${delta > 0 ? "+" : "−"}${unitsText(Math.abs(delta))}`;
}

function receiveCostLine(
  body: Extract<StockBody, { action: "receive" }>,
  target: StockTarget
): SummaryLine | null {
  if (target.costUnavailable) {
    return null;
  }
  try {
    const average = calculateMovingAverageCost({
      currentAverageCost: target.movingAverageCost,
      currentQuantity: target.quantity,
      receivedQuantity: body.quantity,
      unitCost: body.unitCost,
    });
    // The model keeps six places; the screen shows centavos, rounded half-up (money.md).
    const shown = DecimalAmount.from(average).toMoneyHalfUp().toString();
    return {
      label: "Custo médio previsto",
      value: `${formatBrlAmount(shown)}, aproximado; o Polaris recalcula`,
    };
  } catch {
    return null;
  }
}

/** A receipt cannot be edited: the total shows a lot's price typed as the cost of each unit. */
function receiveTotalLine(
  body: Extract<StockBody, { action: "receive" }>
): SummaryLine | null {
  if (body.quantity < 2) {
    return null;
  }
  const total = DecimalAmount.from(body.unitCost).multiplyByQuantity(
    body.quantity
  );
  return {
    label: "Total da entrada",
    value: formatBrlCents(total.toString()),
  };
}

/** The one line the cost panel asks to accept: the cost, the units it covers, and that it is final. */
export function costSummaryText(
  body: Extract<StockBody, { action: "cost" }>
): string {
  return `${formatBrlCents(body.valuationUnitCost)} por unidade, para ${unitsText(body.physicalQuantity)}. Depois de confirmar, o custo não pode ser editado.`;
}

/** "Para as 5 unidades que você tem agora.": the quantity the cost covers is the balance, not a field. */
export function costUnitsText(quantity: number): string {
  return quantity === 1
    ? "Para a unidade que você tem agora."
    : `Para as ${unitsText(quantity)} que você tem agora.`;
}

/** What the operator is about to register, in plain terms. */
export function stockSummary(
  body: StockBody,
  target: StockTarget
): SummaryLine[] {
  const lines: SummaryLine[] = [
    {
      label: target.variantText === null ? "Produto" : "Variante",
      value: itemName(target),
    },
  ];
  const moved = targetMovementText(target);
  if (moved !== null) {
    lines.push({ label: "Último movimento", value: moved });
  }
  if (body.action === "receive") {
    lines.push(
      { label: "Quantidade recebida", value: signedUnits(body.quantity) },
      { label: "Custo unitário", value: formatBrlCents(body.unitCost) }
    );
    const total = receiveTotalLine(body);
    if (total) {
      lines.push(total);
    }
    lines.push(
      {
        label: "Data do recebimento",
        value: formatCalendarDate(body.occurredOn),
      },
      {
        label: BALANCE_AFTER_LABEL,
        value: `${unitsText(target.quantity + body.quantity)} (hoje ${formatQuantity(target.quantity)})`,
      }
    );
    const cost = receiveCostLine(body, target);
    if (cost) {
      lines.push(cost);
    }
    return lines;
  }
  if (body.action === "cost") {
    return lines;
  }
  if (body.action === "count") {
    lines.push(
      { label: "Quantidade contada", value: unitsText(body.physicalQuantity) },
      { label: "Saldo no sistema", value: unitsText(target.quantity) },
      {
        label: "Diferença",
        value: signedUnits(body.physicalQuantity - target.quantity),
      },
      { label: "Data da contagem", value: formatCalendarDate(body.occurredOn) }
    );
    if (body.valuationUnitCost !== null) {
      lines.push({
        label: "Custo unitário informado",
        value: formatBrlCents(body.valuationUnitCost),
      });
    } else if (
      target.movingAverageCost === null &&
      !target.costUnavailable &&
      body.physicalQuantity > 0
    ) {
      lines.push({
        label: "Custo",
        value: "continua desconhecido (nenhum custo informado)",
      });
    }
    return lines;
  }
  lines.push(
    { label: "Quantidade baixada", value: signedUnits(-body.quantity) },
    { label: "Motivo", value: writeOffReasonLabel(body.reasonCode) }
  );
  if (body.reasonNote !== null) {
    lines.push({ label: "Observação", value: body.reasonNote });
  }
  lines.push(
    { label: "Data da baixa", value: formatCalendarDate(body.occurredOn) },
    {
      label: BALANCE_AFTER_LABEL,
      value: `${unitsText(target.quantity - body.quantity)} (hoje ${formatQuantity(target.quantity)})`,
    }
  );
  return lines;
}

/** The consequence the operator must accept before confirming. */
export function stockConsequence(action: StockAction): string {
  switch (action) {
    case "receive":
      return "Entra no histórico e muda o custo médio. Não dá para editar; um erro se corrige com contagem ou baixa.";
    case "cost":
      return "Depois de confirmar, o custo não pode ser editado.";
    case "count":
      return "A contagem substitui o saldo pela quantidade contada e fica no histórico, mesmo sem diferença; ela falha se o saldo mudar enquanto você confirma.";
    default:
      return "A baixa tira as unidades do saldo e fica no histórico com o motivo; não muda o custo médio do saldo restante nem cria despesa.";
  }
}

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

export interface StockFailure {
  /** The quantity read is not the one the panel showed: a version conflict can leave it the same. */
  balanceMoved: boolean;
  /** The balance the field message quotes was read again (until then, and if the read fails, it says so without a number). */
  balanceRead: boolean;
  /** The attempt cannot be resent as is: the next confirm gets a fresh one. */
  discardAttempt: boolean;
  /** The field the refusal is about: the message sits there, not in the alert at the foot of the panel. */
  field: StockFieldName | null;
  message: string;
  reason: string | null;
  /** The balance moved or was read stale: read it again. */
  refreshBalance: boolean;
  /** The variant or product changed under the screen: reload the list. */
  reloadList: boolean;
  /** Network, 5xx or any other answer (another 4xx such as a 429): the command may already be registered. */
  unknownOutcome: boolean;
}

interface ReasonOutcome {
  discardAttempt?: boolean;
  field?: StockFieldName;
  message: string;
  refreshBalance?: boolean;
  reloadList?: boolean;
}

/**
 * As recusas do recebimento que nomeiam a linha. A entrada por planilha, de Produtos, lê as frases de `mapStockError`
 * e troca estas pela dela.
 */
export const ITEM_REFUSALS = {
  deleted:
    "O produto deste item foi removido; o estoque não pode mais ser alterado.",
  gone: "Este item não existe mais nesta loja.",
  limit: `A quantidade ultrapassa o limite de ${MAX_QUANTITY_TEXT} unidades por item. Reduza a quantidade.`,
};
const invalidDataMessage =
  "O Polaris recusou os dados na validação. Revise quantidade, data e demais campos.";
const incompatibleMessage =
  "Esta versão da tela não é compatível com o Polaris. Recarregue a página.";

const reasonOutcomes = new Map<string, ReasonOutcome>([
  [
    "insufficient_stock",
    {
      // the field says the new balance once it is read; this is what it says when the read fails
      field: "quantity",
      message: "O Polaris recusou: o saldo mudou. Reduza a quantidade.",
      refreshBalance: true,
    },
  ],
  [
    "inventory_quantity_limit",
    {
      message: ITEM_REFUSALS.limit,
    },
  ],
  [
    "inventory_cost_unavailable",
    {
      message: COST_BLOCK_MESSAGE,
      refreshBalance: true,
    },
  ],
  [
    "stock_command_conflict",
    {
      discardAttempt: true,
      message: ATTEMPT_REUSED_TEXT,
    },
  ],
  [
    "inventory_version_conflict",
    {
      discardAttempt: true,
      field: "physicalQuantity",
      message:
        "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.",
      refreshBalance: true,
    },
  ],
  [
    "product_deleted",
    {
      message: ITEM_REFUSALS.deleted,
      reloadList: true,
    },
  ],
  [
    "inventory_variant_not_found",
    { message: ITEM_REFUSALS.gone, reloadList: true },
  ],
  [
    "product_variant_not_found",
    { message: ITEM_REFUSALS.gone, reloadList: true },
  ],
  ["product_not_found", { message: ITEM_REFUSALS.gone, reloadList: true }],
  [
    "invalid_unit_cost",
    {
      message: `Informe o custo de cada unidade em reais, com até ${COST_DECIMAL_PLACES} casas decimais.`,
    },
  ],
  [
    "inventory_cost_limit",
    {
      message: COST_TEXT_TOO_LARGE,
    },
  ],
  [
    "invalid_inventory_count_input",
    {
      message:
        "A contagem foi recusada. O custo só vale com saldo sem custo conhecido e quantidade contada maior que zero.",
    },
  ],
  ["invalid_receive_stock_input", { message: invalidDataMessage }],
  ["invalid_write_off_stock_input", { message: invalidDataMessage }],
  ["invalid_stock_movement", { message: invalidDataMessage }],
  [
    "unsupported_receive_stock_command_version",
    { message: incompatibleMessage },
  ],
  [
    "unsupported_inventory_count_command_version",
    { message: incompatibleMessage },
  ],
  [
    "unsupported_write_off_stock_command_version",
    { message: incompatibleMessage },
  ],
]);

function stockFailure(
  message: string,
  options: {
    discardAttempt?: boolean;
    field?: StockFieldName;
    reason?: string | null;
    refreshBalance?: boolean;
    reloadList?: boolean;
    unknownOutcome?: boolean;
  } = {}
): StockFailure {
  return {
    balanceMoved: false,
    balanceRead: false,
    discardAttempt: options.discardAttempt ?? false,
    field: options.field ?? null,
    message,
    reason: options.reason ?? null,
    refreshBalance: options.refreshBalance ?? false,
    reloadList: options.reloadList ?? false,
    unknownOutcome: options.unknownOutcome ?? false,
  };
}

function genericFailure(code: string | undefined): StockFailure {
  switch (code) {
    case "UNAUTHORIZED":
      return stockFailure("O movimento de estoque não foi registrado.");
    case "FORBIDDEN":
      return stockFailure(
        "Sua conta não tem permissão para alterar o estoque nesta loja."
      );
    case "BAD_REQUEST":
      return stockFailure(invalidDataMessage);
    case "PAYLOAD_TOO_LARGE":
      return stockFailure(
        "O movimento de estoque não foi registrado: o pedido ficou grande demais. Recarregue a página e tente novamente."
      );
    case "NOT_FOUND":
      return stockFailure(ITEM_REFUSALS.gone, { reloadList: true });
    default:
      return stockFailure(
        "O estado do estoque mudou. Atualizamos o saldo; revise e tente novamente.",
        { refreshBalance: true }
      );
  }
}

/** The refusals of the cost path in its own words: it never says count or valuation. */
const costReasonOutcomes = new Map<string, ReasonOutcome>([
  [
    "inventory_version_conflict",
    {
      discardAttempt: true,
      field: "valuationUnitCost",
      message:
        "O saldo mudou depois que você abriu o painel. Atualizamos o saldo: revise e confirme o custo de novo.",
      refreshBalance: true,
    },
  ],
  [
    "invalid_inventory_count_input",
    {
      discardAttempt: true,
      message:
        "O Polaris não aceitou o custo: este item já tem custo ou está sem saldo. Atualizamos o saldo.",
      refreshBalance: true,
    },
  ],
]);

function reasonOutcome(
  action: StockAction,
  reason: string
): ReasonOutcome | undefined {
  return (
    (action === "cost" ? costReasonOutcomes.get(reason) : undefined) ??
    reasonOutcomes.get(reason)
  );
}

/**
 * Maps an oRPC error. A definite answer (`isDefiniteRpcRejection`: nothing was recorded) keeps editing open;
 * network, 5xx, a 429 or another 4xx outside that list, and unknown errors may have taken effect and
 * lock the attempt. A known `data.reason` refines the per-code message.
 */
export function mapStockError(
  action: StockAction,
  error: unknown
): StockFailure {
  if (!isDefiniteRpcRejection(error)) {
    const { ending, noun } = STOCK_ACTION_LABELS[action];
    return stockFailure(
      `Não foi possível confirmar se ${noun} foi registrad${ending}. A tentativa ficou bloqueada para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não duplica o movimento. Se sair desta tela, confira o estoque antes de lançar de novo.`,
      { unknownOutcome: true }
    );
  }
  const unaccepted = legalAcceptanceMessage(error);
  if (unaccepted !== undefined) {
    return stockFailure(unaccepted);
  }
  const code = rpcErrorCode(error);
  const refinable =
    code === "BAD_REQUEST" || code === "NOT_FOUND" || code === "CONFLICT";
  const reason = refinable ? (rpcErrorReason(error) ?? null) : null;
  const outcome = reason === null ? undefined : reasonOutcome(action, reason);
  if (outcome) {
    const { field } = outcome;
    return stockFailure(outcome.message, {
      discardAttempt: outcome.discardAttempt ?? false,
      ...(field === undefined ? {} : { field }),
      reason,
      refreshBalance: outcome.refreshBalance ?? false,
      reloadList: outcome.reloadList ?? false,
    });
  }
  return { ...genericFailure(code), reason };
}

/* -------------------------------------------------------------------------- */
/* Flow state                                                                 */
/* -------------------------------------------------------------------------- */

interface StockAttempt {
  commandId: string;
  signature: string;
}

type StockSubmission =
  | { phase: "idle" }
  | { phase: "submitting" }
  /** A definite failure: nothing was recorded; editing stays open. */
  | { failure: StockFailure; phase: "failed" }
  /** Unknown outcome: the form is locked on this attempt. */
  | { confirmingDiscard: boolean; failure: StockFailure; phase: "locked" }
  | {
      balance: InventoryBalanceReadModel;
      message: string;
      phase: "success";
      /** Kept on this device until the server confirms it (no connection). */
      queued: boolean;
      replayed: boolean;
    };

export interface StockCommandState {
  action: StockAction;
  attempt: StockAttempt | null;
  draft: StockDraft;
  /** The draft the panel opened with: what "changed" and a fresh start are measured against. */
  initial: StockDraft;
  showErrors: boolean;
  step: "confirming" | "editing";
  submission: StockSubmission;
  target: StockTarget;
  today: string;
}

/**
 * The quantity a receive panel opens with when the link asks for one: a whole number the variant can still take, or 1.
 */
function openingQuantity(
  requested: number | undefined,
  balance: number
): string {
  if (
    requested === undefined ||
    !Number.isSafeInteger(requested) ||
    requested < 1 ||
    balance + requested > MAX_INVENTORY_QUANTITY
  ) {
    return "1";
  }
  return String(requested);
}

function stockStateFrom(
  action: StockAction,
  target: StockTarget,
  today: string,
  initial: StockDraft
): StockCommandState {
  return {
    action,
    attempt: null,
    draft: initial,
    initial,
    showErrors: false,
    step: "editing",
    submission: { phase: "idle" },
    target,
    today,
  };
}

export function startStockCommand(
  action: StockAction,
  target: StockTarget,
  today: string,
  requestedQuantity?: number
): StockCommandState {
  const base = initialStockDraft(action, today);
  return stockStateFrom(
    action,
    target,
    today,
    base.action === "receive"
      ? {
          ...base,
          quantity: openingQuantity(requestedQuantity, target.quantity),
        }
      : base
  );
}

function isStockSubmitting(state: StockCommandState): boolean {
  return state.submission.phase === "submitting";
}

/** True while editing is not allowed: in flight, an unknown outcome, or done. */
export function isStockLocked(state: StockCommandState): boolean {
  return (
    state.submission.phase === "submitting" ||
    state.submission.phase === "locked" ||
    state.submission.phase === "success"
  );
}

/**
 * Whether something was typed in the panel and not sent: a field no longer at its starting value, and the
 * command not yet done. Opening the panel with today's date alone is not work.
 */
export function isStockDraftChanged(state: StockCommandState): boolean {
  if (state.submission.phase === "success") {
    return false;
  }
  return isDraftChanged(state.draft, state.initial);
}

/** The panel can be closed unless a request is in flight or its outcome unknown. */
export function canCloseStock(state: StockCommandState): boolean {
  return (
    state.submission.phase !== "submitting" &&
    state.submission.phase !== "locked"
  );
}

export function editStockField(
  state: StockCommandState,
  field: StockFieldName,
  value: string
): StockCommandState {
  if (isStockLocked(state) || state.step !== "editing") {
    return state;
  }
  if (!STOCK_FIELD_ORDER[state.action].includes(field)) {
    return state;
  }
  const draft = { ...state.draft, [field]: value } as StockDraft;
  // editing the field a refusal is about retires that refusal: the local check takes over
  const { submission } = state;
  const refusedHere =
    submission.phase === "failed" && submission.failure.field === field;
  return refusedHere
    ? { ...state, draft, submission: { phase: "idle" } }
    : { ...state, draft };
}

/** The server's or the device's refusal that belongs to a field, once it can be said (the balance is read). */
export function stockFieldRefusal(
  state: StockCommandState
): { field: StockFieldName; message: string } | null {
  const { submission } = state;
  if (submission.phase !== "failed") {
    return null;
  }
  const { failure } = submission;
  // a balance read as 0 leaves nothing to reduce: the block notice says it, alone
  if (
    failure.field === null ||
    stockActionBlock(state.action, state.target) !== null
  ) {
    return null;
  }
  return {
    field: failure.field,
    message: failure.balanceRead
      ? (balanceReadMessage(state, failure) ?? failure.message)
      : failure.message,
  };
}

/** What a field refusal says once the balance is read: the number is the new one. */
function balanceReadMessage(
  state: StockCommandState,
  failure: StockFailure
): string | null {
  const balance = formatQuantity(state.target.quantity);
  if (failure.reason === "insufficient_stock") {
    return `O Polaris recusou: o saldo agora é ${balance}. Reduza a quantidade.`;
  }
  if (failure.reason === "inventory_version_conflict") {
    const what = state.action === "cost" ? "o custo" : "a quantidade contada";
    return failure.balanceMoved
      ? `O saldo no sistema mudou para ${balance}. Confira ${what} e confirme de novo.`
      : `Houve outro movimento neste item. O saldo no sistema é ${balance}. Confira ${what} e confirme de novo.`;
  }
  return null;
}

const BALANCE_UPDATE_BEFORE_ADVICE = / Atualizamos o saldo[:;] (\p{L})/u;
const BALANCE_UPDATE_AT_END = / Atualizamos o saldo\.$/;

/** The refusal text without the sentence that says the balance was updated. */
function withoutBalanceUpdate(message: string): string {
  return message
    .replace(
      BALANCE_UPDATE_BEFORE_ADVICE,
      (_found, letter: string) => ` ${letter.toUpperCase()}`
    )
    .replace(BALANCE_UPDATE_AT_END, "");
}

/**
 * The balance could not be read again: the refusal on screen stops saying it was updated. Only the refusal
 * that asked for the read changes; one the person already replaced or retired is left alone.
 */
export function markBalanceUnread(
  state: StockCommandState,
  failure: StockFailure
): StockCommandState {
  const { submission } = state;
  if (submission.phase !== "failed" || submission.failure !== failure) {
    return state;
  }
  const message = withoutBalanceUpdate(failure.message);
  return message === failure.message
    ? state
    : {
        ...state,
        submission: { ...submission, failure: { ...failure, message } },
      };
}

const LIST_UPDATED_SENTENCE = " Atualizamos a lista.";

/**
 * The list was read again after the refusal: only now the refusal on screen says it was updated. One the
 * person already replaced or retired is left alone.
 */
export function markListRead(
  state: StockCommandState,
  failure: StockFailure
): StockCommandState {
  const { submission } = state;
  if (
    submission.phase !== "failed" ||
    submission.failure !== failure ||
    !failure.reloadList
  ) {
    return state;
  }
  return {
    ...state,
    submission: {
      ...submission,
      failure: { ...failure, message: failure.message + LIST_UPDATED_SENTENCE },
    },
  };
}

/** The balance came back: a refusal about a field quotes it from now on. */
function markBalanceRead(
  state: StockCommandState,
  quantity: number
): StockCommandState {
  const { submission } = state;
  return submission.phase === "failed" && submission.failure.field !== null
    ? {
        ...state,
        submission: {
          ...submission,
          failure: {
            ...submission.failure,
            balanceMoved: quantity !== state.target.quantity,
            balanceRead: true,
          },
        },
      }
    : state;
}

/** Format errors always show; "not filled in yet" ones only after a review try. A blocked action shows none: the block notice speaks alone. */
export function visibleStockIssues(state: StockCommandState): StockIssue[] {
  if (stockActionBlock(state.action, state.target) !== null) {
    return [];
  }
  const { issues } = validateStockDraft(state.draft, state.target, state.today);
  return state.showErrors ? issues : issues.filter((found) => !found.empty);
}

/** First step: validates the draft and moves to the confirmation step. */
export function reviewStock(state: StockCommandState): StockCommandState {
  if (isStockLocked(state) || state.step !== "editing") {
    return state;
  }
  if (stockActionBlock(state.action, state.target) !== null) {
    return state;
  }
  return validateStockDraft(state.draft, state.target, state.today).body ===
    null
    ? { ...state, showErrors: true }
    : { ...state, showErrors: false, step: "confirming" };
}

export function backToStockEditing(
  state: StockCommandState
): StockCommandState {
  return isStockLocked(state) || state.step !== "confirming"
    ? state
    : { ...state, step: "editing" };
}

/** A fresher balance replaces the target; the draft is kept for revision. */
export function retargetStock(
  state: StockCommandState,
  balance: InventoryBalanceReadModel
): StockCommandState {
  if (balance.variantId !== state.target.variantId) {
    return state;
  }
  return {
    ...markBalanceRead(state, balance.quantity),
    step: state.submission.phase === "locked" ? state.step : "editing",
    target: retarget(state.target, balance),
  };
}

/**
 * The server answered for a panel opened over the device's copy. Its cost is taken only for the balance the panel
 * shows: over another one it would predict a wrong average and inform a cost for units that are not there. What was
 * typed stays, and a send in flight or in doubt waits, so no block is drawn over it.
 */
export function stockCostArrived(
  state: StockCommandState,
  server:
    | Pick<StockTarget, "movingAverageCost" | "quantity" | "version">
    | undefined
): StockCommandState {
  const { phase } = state.submission;
  if (
    server === undefined ||
    !state.target.costUnavailable ||
    server.quantity !== state.target.quantity ||
    server.version !== state.target.version ||
    phase === "submitting" ||
    phase === "locked"
  ) {
    return state;
  }
  const { costUnavailable: _device, updatedAt: _stale, ...rest } = state.target;
  const target = { ...rest, movingAverageCost: server.movingAverageCost };
  return {
    ...state,
    // a review of what can no longer be confirmed goes back to the fields
    step:
      stockActionBlock(state.action, target) === null ? state.step : "editing",
    target,
  };
}

/* -------------------------------------------------------------------------- */
/* Submission                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A repeat of an identical payload keeps the command ID, so the server replays
 * it; any edit gives a fresh one.
 */
function resolveStockAttempt(
  previous: StockAttempt | null,
  signature: string,
  createId: () => string
): StockAttempt {
  return previous !== null && previous.signature === signature
    ? previous
    : { commandId: createId(), signature };
}

export type PreparedStock =
  | { call: StockCall; ok: true; state: StockCommandState }
  | { ok: false; state: StockCommandState };

function rejected(state: StockCommandState, message: string): PreparedStock {
  return {
    ok: false,
    state: {
      ...state,
      step: "editing",
      submission: { failure: stockFailure(message), phase: "failed" },
    },
  };
}

function buildCall(
  body: StockBody,
  ids: { commandId: string; organizationId: string; variantId: string }
): StockCall {
  const base = {
    ...ids,
    commandVersion: 1 as const,
    occurredOn: body.occurredOn,
  };
  if (body.action === "receive") {
    return {
      action: "receive",
      input: { ...base, quantity: body.quantity, unitCost: body.unitCost },
    };
  }
  if (body.action === "count") {
    return {
      action: "count",
      input: {
        ...base,
        expectedVersion: body.expectedVersion,
        physicalQuantity: body.physicalQuantity,
        ...(body.valuationUnitCost === null
          ? {}
          : { valuationUnitCost: body.valuationUnitCost }),
      },
    };
  }
  if (body.action === "cost") {
    // the count the server already has: the balance as read, its version, and the cost; no quantity is typed
    return {
      action: "count",
      input: {
        ...base,
        expectedVersion: body.expectedVersion,
        physicalQuantity: body.physicalQuantity,
        valuationUnitCost: body.valuationUnitCost,
      },
    };
  }
  return {
    action: "write_off",
    input: {
      ...base,
      quantity: body.quantity,
      reasonCode: body.reasonCode,
      ...(body.reasonNote === null ? {} : { reasonNote: body.reasonNote }),
    },
  };
}

/** The same domain normalizers the server runs, as a last local check. */
function passesDomainCheck(call: StockCall): boolean {
  try {
    if (call.action === "receive") {
      normalizeReceiveStockInput(call.input);
    } else if (call.action === "count") {
      normalizeInventoryCountInput({
        ...call.input,
        valuationUnitCost: call.input.valuationUnitCost ?? null,
      });
    } else {
      normalizeWriteOffStockInput({
        ...call.input,
        reasonNote: call.input.reasonNote ?? null,
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds the single command and marks it in flight. It runs from the
 * confirmation step, or as a retry of a locked attempt. A second start while a
 * request is in flight is refused.
 */
export function prepareStockSubmission(input: {
  createId: () => string;
  organizationId: string;
  state: StockCommandState;
}): PreparedStock {
  const { state } = input;
  const retrying = state.submission.phase === "locked";
  if (
    isStockSubmitting(state) ||
    state.submission.phase === "success" ||
    !(retrying || state.step === "confirming")
  ) {
    return { ok: false, state };
  }
  const { body } = validateStockDraft(state.draft, state.target, state.today);
  if (body === null) {
    return rejected(
      state,
      "Revise os campos do formulário antes de confirmar."
    );
  }
  const attempt = resolveStockAttempt(
    state.attempt,
    JSON.stringify({
      body,
      organizationId: input.organizationId,
      variantId: state.target.variantId,
    }),
    input.createId
  );
  const call = buildCall(body, {
    commandId: attempt.commandId,
    organizationId: input.organizationId,
    variantId: state.target.variantId,
  });
  if (!passesDomainCheck(call)) {
    return rejected(
      state,
      "Os dados não passaram na validação final. Revise quantidade, custo e data."
    );
  }
  return {
    call,
    ok: true,
    state: { ...state, attempt, submission: { phase: "submitting" } },
  };
}

function queuedStockMessage(
  action: StockAction,
  result: StockResult,
  before: StockTarget
): string {
  const balanceText = `Saldo no aparelho: ${unitsText(result.balance.quantity)}.`;
  const { ending, noun } = STOCK_ACTION_LABELS[action];
  const delta =
    action === "count"
      ? ` (${signedUnits(result.balance.quantity - before.quantity)})`
      : "";
  return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} guardad${ending} neste aparelho${delta}. ${balanceText} Só vale quando o Polaris confirmar, assim que houver conexão (acompanhe em Pendências).`;
}

function stockSuccessMessage(
  action: StockAction,
  result: StockResult,
  before: StockTarget,
  queued: boolean
): string {
  if (queued) {
    return queuedStockMessage(action, result, before);
  }
  if (result.replayed) {
    return "Este mesmo pedido já tinha sido registrado. Nada foi duplicado.";
  }
  if (action === "cost") {
    return "Custo informado.";
  }
  if (action === "receive") {
    return "Recebimento registrado.";
  }
  if (action === "count") {
    const delta = result.balance.quantity - before.quantity;
    return delta === 0
      ? "Contagem registrada, sem diferença."
      : `Contagem registrada (${signedUnits(delta)}).`;
  }
  return "Baixa registrada.";
}

export function stockSucceeded(
  state: StockCommandState,
  result: StockResult,
  queued = false
): StockCommandState {
  return {
    ...state,
    attempt: null,
    submission: {
      balance: result.balance,
      message: stockSuccessMessage(state.action, result, state.target, queued),
      phase: "success",
      queued,
      replayed: result.replayed,
    },
    target: retarget(state.target, result.balance),
  };
}

/** A definite failure reopens editing; an unknown outcome locks the attempt. */
export function stockFailed(
  state: StockCommandState,
  error: unknown
): StockCommandState {
  return applyStockFailure(state, mapStockError(state.action, error));
}

/** The same as `stockFailed` for a failure already mapped: the screen keeps this very object, so a later step can tell it is still the refusal on screen. */
export function applyStockFailure(
  state: StockCommandState,
  failure: StockFailure
): StockCommandState {
  if (failure.unknownOutcome) {
    return {
      ...state,
      submission: { confirmingDiscard: false, failure, phase: "locked" },
    };
  }
  return {
    ...state,
    attempt: failure.discardAttempt ? null : state.attempt,
    step: "editing",
    submission: { failure, phase: "failed" },
  };
}

/**
 * Nothing could be kept on the device (not enough stock there, an expired
 * authorization, no room): a definite failure, editing reopens and the same
 * attempt can be tried again.
 */
export function stockQueueFailed(
  state: StockCommandState,
  error: unknown
): StockCommandState {
  const name = error instanceof Error ? error.name : "";
  let field: StockFieldName | undefined;
  let message =
    "Não foi possível guardar neste aparelho. Confira se este aparelho ainda pode usar sem conexão e se há espaço nele, e tente novamente. Nada foi guardado.";
  if (name === "InsufficientLocalStockError") {
    message =
      "Estoque insuficiente neste aparelho: a baixa deixaria o saldo abaixo de zero. Reduza a quantidade.";
    field = "quantity";
  } else if (name === "StaleLocalCountError") {
    message =
      "O saldo deste aparelho mudou depois que você abriu a contagem. Feche e abra a contagem de novo para revisar a quantidade.";
  } else if (isOutboxFull(error)) {
    message = OUTBOX_FULL_TEXT;
  }
  return {
    ...state,
    step: "editing",
    submission: {
      failure: stockFailure(message, field === undefined ? {} : { field }),
      phase: "failed",
    },
  };
}

/**
 * Where a confirmation goes. Without a connection a movement is kept on the device, but a cost is refused: it names the
 * balance as read, which could change before it is sent. Without a copy on the device to keep it in, nothing is sent: a
 * request that cannot leave would fail like one with no answer and lock the attempt. An attempt locked on the server
 * (outcome unknown) is retried there, as it was sent: sending it to the device with another payload could record the
 * movement twice.
 */
export function stockConfirmRoute(
  state: StockCommandState,
  onDevice: boolean,
  online = true
): "device" | "refuse" | "server" | "wait" {
  if (state.submission.phase === "locked") {
    return "server";
  }
  if (onDevice) {
    return state.action === "cost" ? "refuse" : "device";
  }
  return online ? "server" : "wait";
}

const NOT_SENT_OFFLINE_TEXTS: Readonly<Record<StockAction, string>> = {
  cost: "Sem conexão. O custo não foi gravado: confirme de novo quando a conexão voltar.",
  count:
    "Sem conexão. A contagem não foi registrada: confirme de novo quando a conexão voltar.",
  receive:
    "Sem conexão. O recebimento não foi registrado: confirme de novo quando a conexão voltar.",
  write_off:
    "Sem conexão. A baixa não foi registrada: confirme de novo quando a conexão voltar.",
};

/** The reason of the refusal that only holds until the connection is back. */
const AWAITING_CONNECTION = "awaiting_connection";

/**
 * Confirmed without a connection and nothing was sent: the same step waits for it. That is every movement with no copy
 * on the device, and a cost even with one: it is never kept there to be sent later, because the balance it names could
 * change meanwhile.
 */
export function stockAwaitsConnection(
  state: StockCommandState
): StockCommandState {
  return {
    ...state,
    submission: {
      failure: stockFailure(NOT_SENT_OFFLINE_TEXTS[state.action], {
        reason: AWAITING_CONNECTION,
      }),
      phase: "failed",
    },
  };
}

export function isStockAwaitingConnection(state: StockCommandState): boolean {
  return (
    state.submission.phase === "failed" &&
    state.submission.failure.reason === AWAITING_CONNECTION
  );
}

/** The connection is back: the refusal that waited for it leaves the screen. Nothing is sent. */
export function stockConnectionReturned(
  state: StockCommandState
): StockCommandState {
  return isStockAwaitingConnection(state)
    ? { ...state, submission: { phase: "idle" } }
    : state;
}

/** First step of discarding a locked attempt: only asks for confirmation. */
export function requestDiscardStock(
  state: StockCommandState
): StockCommandState {
  return state.submission.phase === "locked"
    ? { ...state, submission: { ...state.submission, confirmingDiscard: true } }
    : state;
}

export function cancelDiscardStock(
  state: StockCommandState
): StockCommandState {
  return state.submission.phase === "locked"
    ? {
        ...state,
        submission: { ...state.submission, confirmingDiscard: false },
      }
    : state;
}

/**
 * Second step: abandons the locked attempt and starts the form over. Returns
 * null unless the operator already saw and accepted the confirmation step.
 */
export function discardLockedStock(
  state: StockCommandState
): StockCommandState | null {
  return state.submission.phase === "locked" &&
    state.submission.confirmingDiscard
    ? stockStateFrom(state.action, state.target, state.today, state.initial)
    : null;
}

export function stockSubmitLabel(state: StockCommandState): string {
  if (isStockSubmitting(state)) {
    return "Registrando…";
  }
  return state.submission.phase === "locked"
    ? "Tentar novamente"
    : STOCK_ACTION_LABELS[state.action].confirm;
}
