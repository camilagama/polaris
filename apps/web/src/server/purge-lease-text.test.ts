import {
  ORGANIZATION_PURGE_LEASE_SECONDS,
  organizationPurgeRefusalMessage,
} from "@polaris/domain/privacy/organization-purge";
import { describe, expect, it } from "vitest";

const LEASE_MINUTES = ORGANIZATION_PURGE_LEASE_SECONDS / 60;

describe("recusa do purge em execução: concessão igual à do domínio", () => {
  it("a frase diz os minutos da constante", () => {
    expect(organizationPurgeRefusalMessage("purge_in_progress")).toContain(
      `(até ${LEASE_MINUTES} minutos)`
    );
  });

  it("a concessão é um número inteiro de minutos", () => {
    expect(Number.isInteger(LEASE_MINUTES)).toBe(true);
  });
});
