import { describe, expect, it } from "vitest";
import {
  isSecurityPrefix,
  tenantAuditEventCheckSql,
} from "./tenant-audit-events";

const DEFAULT_COLUMN_CHECK = /^event_type IN \(/;
const NAMED_COLUMN_CHECK = /^e\.kind IN \(/;

describe("isSecurityPrefix", () => {
  it("looks only at the start of the type", () => {
    expect(isSecurityPrefix("membership.invited")).toBe(true);
    expect(isSecurityPrefix("team.membership.invited")).toBe(false);
  });
});

describe("tenantAuditEventCheckSql", () => {
  it("checks event_type when no column is named", () => {
    expect(tenantAuditEventCheckSql()).toMatch(DEFAULT_COLUMN_CHECK);
  });

  it("checks the column it is given", () => {
    expect(tenantAuditEventCheckSql("e.kind")).toMatch(NAMED_COLUMN_CHECK);
  });
});
