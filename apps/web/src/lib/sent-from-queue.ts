import { createListenerSet } from "./listener-set";

/**
 * A sale or a stock movement kept on the device was accepted by the server: what the Início read before may not have
 * it. A counter, so the Início that is open reads again; one opened later reads anyway.
 */

let version = 0;
const changes = createListenerSet();

export function markSentFromQueue(): void {
  version += 1;
  changes.emit();
}

export function sentFromQueueVersion(): number {
  return version;
}

export const subscribeSentFromQueue = changes.subscribe;
