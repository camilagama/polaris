import { SERVER_EMAIL_PATTERN } from "../lib/email-pattern";

/**
 * The password that shows after the e-mail (identifier-first, design v5.2, amendment of the sign-in cut): only the shape of the address is looked at, never the server, so the flow is the same whether the
 * account exists or not. A complete shape is the one the submit accepts (`SERVER_EMAIL_PATTERN`), so the error of the
 * field never leaves for an address the submit would refuse. The rule of the region:
 *
 * - an address with a complete shape opens it; an empty field closes it;
 * - an address that stops being complete leaves it as it is (no jump of the layout while correcting);
 * - a password that arrives (a password manager filling both fields) opens it.
 */
export function isCompleteEmail(value: string): boolean {
  return SERVER_EMAIL_PATTERN.test(value.trim());
}

/** Whether the region is open after the e-mail became `value`. */
export function openAfterEmail(open: boolean, value: string): boolean {
  if (value.trim() === "") {
    return false;
  }
  return open || isCompleteEmail(value);
}

/** Whether the region is open after the password became `value` (typed, or filled by a manager). */
export function openAfterPassword(open: boolean, value: string): boolean {
  return open || value !== "";
}

export type EmailEnter = "focus-password" | "incomplete";

/**
 * Enter in the e-mail field, before the region opens there is no button to submit: a complete address
 * opens the region and takes the focus to the password; an incomplete one gets the local error (a silent
 * Enter looks like a broken button).
 */
export function emailEnter(value: string): EmailEnter {
  return isCompleteEmail(value) ? "focus-password" : "incomplete";
}
