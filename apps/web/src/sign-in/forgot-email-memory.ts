/**
 * The e-mail typed on `/entrar`, carried to `/esqueci-a-senha` by the tab: the link loads the page again. It is
 * personal data on a phone that may be shared, so it never goes in the address or in `localStorage`, and it lives for
 * one page load only: the destination takes it, and any other page of the app drops it.
 */

import { type SessionStore, sessionStore } from "../lib/session-store";
import { createTabMemory } from "../lib/tab-memory";

const memory = createTabMemory("polaris.signIn.forgotEmail");

export function carryForgotEmail(
  email: string,
  store: SessionStore | null = sessionStore()
): void {
  memory.write(store, email);
}

export function forgetForgotEmail(
  store: SessionStore | null = sessionStore()
): void {
  memory.forget(store);
}

/** The carried e-mail, dropped as it is read; empty when there is none. */
export function takeForgotEmail(
  store: SessionStore | null = sessionStore()
): string {
  const email = memory.read(store) ?? "";
  memory.forget(store);
  return email;
}
