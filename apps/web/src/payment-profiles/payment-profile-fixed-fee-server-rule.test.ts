import { normalizePaymentProfile } from "@polaris/domain/sales/payment-profile";
import { describe, expect, it } from "vitest";
import {
  blankRule,
  draftProblems,
  type FeeDraft,
  FIXED_RULE_TEXT,
  type ProfileDraft,
  type RuleDraft,
  ruleFieldId,
  ruleInput,
} from "./payment-profile-draft";

const NINETEEN_DIGITS = "1000000000000000000";
const EIGHTEEN_DIGITS = "999999999999999999";

const REFUSED = [
  "0,505",
  "1.000",
  "1e5",
  "0x10",
  "+5",
  ".5",
  "5.",
  NINETEEN_DIGITS,
  "",
  "x",
  "-0.5",
  "1.500,50",
  "1 000",
  "1,5,5",
  `1${"0".repeat(64)}`,
];
const ACCEPTED = [
  "0",
  "0,5",
  "0.50",
  "10",
  "10,00",
  "1234,56",
  EIGHTEEN_DIGITS,
  "-0",
  "-0,00",
  " 0,50 ",
];

const PARTS = ["processing", "anticipation"] as const;
const MODES = ["fixed", "fixed_and_percentage"] as const;

function fixedFee(fixedAmount: string, mode: (typeof MODES)[number]): FeeDraft {
  return { fixedAmount, mode, percentage: mode === "fixed" ? "" : "2,5" };
}

type Part = (typeof PARTS)[number];
type Mode = (typeof MODES)[number];

function ruleWith(part: Part, mode: Mode, fixedAmount: string): RuleDraft {
  const rule = blankRule();
  const fee = fixedFee(fixedAmount, mode);
  return part === "processing"
    ? { ...rule, processingFee: fee }
    : { ...rule, anticipationFee: fee };
}

const screenRefuses = (part: Part, mode: Mode, text: string) => {
  const rule = ruleWith(part, mode, text);
  const draft: ProfileDraft = { name: "A", rules: [rule] };
  return (
    draftProblems(draft)[ruleFieldId(rule, `${part}-fixed`)] === FIXED_RULE_TEXT
  );
};

const serverRefuses = (part: Part, mode: Mode, text: string) => {
  try {
    normalizePaymentProfile({
      name: "A",
      rules: [ruleInput(ruleWith(part, mode, text))],
    });
    return false;
  } catch {
    return true;
  }
};

describe.each(
  PARTS.flatMap((part) => MODES.map((mode) => [part, mode] as const))
)(
  "valor fixo da taxa (%s, %s): a tela recusa o que o servidor recusa",
  (part, mode) => {
    it.each(REFUSED)("recusa %j na tela e no servidor", (text) => {
      expect(screenRefuses(part, mode, text)).toBe(true);
      expect(serverRefuses(part, mode, text)).toBe(true);
    });

    it.each(ACCEPTED)("aceita %j na tela e no servidor", (text) => {
      expect(screenRefuses(part, mode, text)).toBe(false);
      expect(serverRefuses(part, mode, text)).toBe(false);
    });
  }
);
