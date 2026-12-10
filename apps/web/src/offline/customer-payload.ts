export interface CustomerPayload {
  customerId: string;
  email: string | null;
  name: string;
  notes: string | null;
  phone: string | null;
  [key: string]: string | null;
}

export function isCustomerPayload(value: unknown): value is CustomerPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const row = value as Record<string, unknown>;
  return typeof row.customerId === "string" && typeof row.name === "string";
}
