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
