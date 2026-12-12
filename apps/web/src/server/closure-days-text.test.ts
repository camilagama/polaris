import type { ClosureNoticeDelivery } from "@polaris/db/privacy-maintenance";
import { CLOSURE_FIRST_NOTICE_LEAD_DAYS } from "@polaris/domain/organization/closure-deadlines";
import { describe, expect, it } from "vitest";
import { closureNoticeContent } from "./privacy/closure-notice-email";

const DAYS_LEFT = `Faltam ${CLOSURE_FIRST_NOTICE_LEAD_DAYS} dias`;

function d30Notice(): ClosureNoticeDelivery {
  return {
    deletableFrom: new Date("2027-01-18T03:00:00.000Z"),
    deletionDate: "2027-01-18",
    dueAt: new Date("2026-12-19T03:00:00.000Z"),
    milestone: "d30",
    noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
    organizationId: "org_closure_days_text",
    organizationName: "Loja de Teste",
    purgeFrom: null,
    recoverUntil: new Date("2026-11-19T12:00:00.000Z"),
    reissue: 0,
    requestedAt: new Date("2026-10-20T12:00:00.000Z"),
    timeZone: "America/Sao_Paulo",
    userId: "user_owner",
  };
}

describe("aviso D-30 do encerramento: dias iguais ao prazo do domínio", () => {

  it("o título diz os dias da constante", () => {
    expect(closureNoticeContent(d30Notice()).heading).toContain(DAYS_LEFT);
  });

  it("o assunto diz os dias da constante", () => {
    expect(closureNoticeContent(d30Notice()).subject).toContain(DAYS_LEFT);
  });

  it("a prévia diz os dias da constante", () => {
    expect(closureNoticeContent(d30Notice()).preview).toContain(DAYS_LEFT);
  });
});
