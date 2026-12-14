import type { PaymentFeeConfigurationReadModel } from "@polaris/contracts";
import {
  MAX_RATE_PERCENTAGE_POINTS,
  Percentage,
} from "@polaris/domain/money/money";
import { countText } from "../lib/count-text";
import { formatBrlAmount } from "../lib/format";

const TRAILING_ZEROS = /0+$/;
const TRAILING_DOT = /\.$/;
const SHOWN_DECIMALS = 2;
const SMALLEST_SHOWN = 0.005;
const percentFormat = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: SHOWN_DECIMALS,
  minimumFractionDigits: 0,
});

/** What the field says when the percentage cannot be a fee rate: the range, with an example. The six decimals are the server's, not the shopkeeper's (U-29). */
export const PERCENTAGE_RULE_TEXT = `Informe um percentual de 0 a ${MAX_RATE_PERCENTAGE_POINTS}, por exemplo 2,5.`;

/**
 * The same check the server runs on a fee percentage (nonnegative, at most 100, up to 6 decimals), before
 * anything is sent. Empty is a problem too: a percentage fee has to say the percentage.
 */
export function percentageProblem(text: string): string | null {
  const value = text.trim();
  if (value === "") {
    return PERCENTAGE_RULE_TEXT;
  }
  try {
    Percentage.fromRate(value);
    return null;
  } catch {
    return PERCENTAGE_RULE_TEXT;
  }
}

/**
 * A stored percentage as the list says it, in pt-BR, with at most two decimals and no trailing zeros: the
 * server keeps six ("3.000000"), the person reads "3%" and "2,5%". A value that is not a number is shown
 * as it came.
 */
export function formatFeePercentage(value: string): string {
  const number = Number(value.trim());
  if (value.trim() === "" || !Number.isFinite(number)) {
    return `${value}%`;
  }
  // a fee that is not zero never reads as "0%"
  if (number > 0 && number < SMALLEST_SHOWN) {
    return "<0,01%";
  }
  return `${percentFormat.format(number)}%`;
}

/**
 * A stored percentage as the field is filled when a profile is edited: without the trailing zeros the server
 * adds ("3.000000" becomes "3") and with the comma the person types ("2.500000" becomes "2,5"), keeping every
 * digit that means something so saving does not change the rate.
 */
export function percentageFieldText(value: string | null): string {
  if (value === null) {
    return "";
  }
  if (!value.includes(".")) {
    return value;
  }
  return value
    .replace(TRAILING_ZEROS, "")
    .replace(TRAILING_DOT, "")
    .replace(".", ",");
}

/** The settlement of a rule as the list says it: "1 dia", "30 dias", or "não informado" when it was left empty. */
export function settlementText(days: number | null): string {
  if (days === null) {
    return "não informado";
  }
  return countText(days, "dia", "dias");
}

export interface FeeText {
  /** The fixed amount in reais ("R$ 0,50"), when the fee has one. */
  fixed: string | null;
  /** The percentage ("2,99%"), when the fee has one. */
  percentage: string | null;
  /** The whole line: the parts joined by " + ", or the words for a fee that is unknown or none. */
  text: string;
  /** The fee was never told: it is shown apart, and never as zero. */
  unknown: boolean;
}

export const FEE_PARTS_SEPARATOR = " + ";

/** A fee as the list says it: the fixed amount in reais with the comma ("R$ 0,50"), the percentage, or both. */
export function describeFee(fee: PaymentFeeConfigurationReadModel): FeeText {
  if (fee.mode === "unknown") {
    return {
      fixed: null,
      percentage: null,
      text: "desconhecida, não é zero",
      unknown: true,
    };
  }
  if (fee.mode === "none") {
    return { fixed: null, percentage: null, text: "nenhuma", unknown: false };
  }
  const fixed =
    fee.fixedAmount === null ? null : formatBrlAmount(fee.fixedAmount);
  const percentage =
    fee.percentage === null ? null : formatFeePercentage(fee.percentage);
  return {
    fixed,
    percentage,
    text: [fixed, percentage].filter(Boolean).join(FEE_PARTS_SEPARATOR),
    unknown: false,
  };
}
