import { describe, expect, it } from "vitest";
import {
  deletionLedgerEntry,
  InvalidDeletionLedgerEntryError,
} from "./deletion-ledger";

const CUSTOMER = "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";
const CASE = "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c";

const entry = {
  entityId: CUSTOMER,
  entityType: "customer",
  operation: "anonymize",
  organizationId: "org_1",
} as const;

describe("deletionLedgerEntry anchors", () => {
  it("refuses a customer ID that only ends with a UUID", () => {
    expect(() =>
      deletionLedgerEntry({ ...entry, entityId: `x${CUSTOMER}` })
    ).toThrow(InvalidDeletionLedgerEntryError);
  });

  it("refuses a privacy case that only ends with a UUID, so no free text reaches the ledger", () => {
    expect(() =>
      deletionLedgerEntry({ ...entry, privacyCaseId: `Maria Silva ${CASE}` })
    ).toThrow(InvalidDeletionLedgerEntryError);
    expect(() =>
      deletionLedgerEntry({ ...entry, privacyCaseId: `${CASE} Maria` })
    ).toThrow(InvalidDeletionLedgerEntryError);
  });
});
