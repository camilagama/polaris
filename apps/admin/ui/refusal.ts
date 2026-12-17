import { type ApiFailure, PROBLEM_TEXT, type Problem } from "./api";
import { minutesText } from "./format";

/** The 429 sentence: how long to wait when the server said, the plain one when it did not. */
export function limitText(failure: ApiFailure): string {
  return failure.retryAfterSeconds === undefined
    ? PROBLEM_TEXT.rate_limited
    : `Limite de consultas por hora atingido. Tente de novo em ${minutesText(failure.retryAfterSeconds)}.`;
}

/** The sentence for a refusal on a support-case screen: a missing case has its own, "invalid" reads as the plain failure. */
export function caseProblemText(problem: Problem): string {
  if (problem === "not_found") {
    return "Este atendimento não foi encontrado.";
  }
  return PROBLEM_TEXT[problem === "invalid" ? "failed" : problem];
}

/**
 * The failures after which a write may have happened all the same (the request left, the answer did not come back or
 * could not be read): they get the sentence that says so, never a plain "failed".
 */
export function writeMayHaveHappened(
  failure: Pick<ApiFailure, "problem">
): boolean {
  return (
    failure.problem === "network" ||
    failure.problem === "failed" ||
    failure.problem === "unavailable" ||
    failure.problem === "plan_catalog_incomplete"
  );
}
