import { isRecord } from "../lib/is-record";

export interface CustomerPayload {
  customerId: string;
  email: string | null;
  name: string;
  notes: string | null;
  phone: string | null;
  [key: string]: string | null;
}

export function isCustomerPayload(value: unknown): value is CustomerPayload {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.customerId === "string" && typeof value.name === "string";
}
