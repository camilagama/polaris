import { CLOSURE_NOTICE_MILESTONES } from "@polaris/domain/organization/closure-deadlines";
import { describe, expect, it } from "vitest";
import { languageTags } from "../email-language-test-support";
import { renderClosureNoticeEmail } from "./closure-notice-email";

describe("the language of the closure e-mails", () => {
  it.each(CLOSURE_NOTICE_MILESTONES)(
    "%s declares Portuguese, never English",
    async (milestone) => {
      const { html } = await renderClosureNoticeEmail(
        {
          deletableFrom: new Date("2027-01-18T03:00:00.000Z"),
          deletionDate: "2027-01-18",
          dueAt: new Date("2027-01-11T03:00:00.000Z"),
          milestone,
          noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
          organizationId: "org_exemplo",
          organizationName: "Loja de Teste",
          purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
          recoverUntil: new Date("2026-11-19T12:00:00.000Z"),
          reissue: 0,
          requestedAt: new Date("2026-10-20T12:00:00.000Z"),
          timeZone: "America/Sao_Paulo",
          userId: "user_exemplo",
        },
        "https://app.exemplo.app"
      );
      const tags = languageTags(html);
      expect(tags.document).toContain('lang="pt-BR"');
      expect(tags.body).toContain('lang="pt-BR"');
      expect(tags.cell).toContain('lang="pt-BR"');
      expect(html).not.toContain('lang="en"');
    }
  );
});
