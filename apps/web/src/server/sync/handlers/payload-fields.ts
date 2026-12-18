import { isUuid } from "@polaris/domain/ids/uuid";
import { InvalidSyncPayloadError } from "../push";

export function asRecord(payload: unknown): Record<string, unknown> {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new InvalidSyncPayloadError();
  }
  return payload as Record<string, unknown>;
}

export function requiredUuid(value: unknown): string {
  if (!isUuid(value)) {
    throw new InvalidSyncPayloadError();
  }
  return value;
}

export function optionalString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new InvalidSyncPayloadError();
  }
  return value;
}

type ErrorClass = abstract new (...args: never[]) => Error;

/** Runs a domain check; an error of `payloadErrors` becomes InvalidSyncPayloadError with it as the cause, any other goes on. */
export function refusedAsPayload(
  check: () => void,
  payloadErrors: readonly ErrorClass[]
): void {
  try {
    check();
  } catch (error) {
    if (payloadErrors.some((type) => error instanceof type)) {
      // biome-ignore lint/style/useErrorCause: the cause is passed in the options object.
      throw new InvalidSyncPayloadError({ cause: error });
    }
    throw error;
  }
}
