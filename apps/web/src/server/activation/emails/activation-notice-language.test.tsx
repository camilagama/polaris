import { describe, expect, it } from "vitest";
import { languageTags } from "../../email-language-test-support";
import { renderActivationNoticeEmail } from "./activation-notice-email";

describe("the language of the tips e-mails", () => {
  it.each(["a1", "a2_s0", "a2_s1", "a3_s0", "a3_s1"] as const)(
    "%s declares Portuguese, never English",
    async (variant) => {
      const { html } = await renderActivationNoticeEmail({
        appBaseUrl: "https://app.exemplo.app",
        store: "Loja Aurora",
        supportEmail: "suporte@exemplo.app",
        unsubscribeToken: "dXNlcl9hdXJvcmE.c2lnbmF0dXJlLW5vdC1yZWFs",
        variant,
      });
      const tags = languageTags(html);
      expect(tags.document).toContain('lang="pt-BR"');
      expect(tags.body).toContain('lang="pt-BR"');
      expect(tags.cell).toContain('lang="pt-BR"');
      expect(html).not.toContain('lang="en"');
    }
  );
});
