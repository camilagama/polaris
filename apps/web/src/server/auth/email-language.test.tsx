import { render } from "react-email";
import { describe, expect, it } from "vitest";
import { languageTags } from "../email-language-test-support";
import {
  EmailVerificationEmail,
  ExistingAccountEmail,
  LoginUnlockEmail,
  PasswordNoticeEmail,
  PasswordResetEmail,
} from "./emails";

const URL_EXAMPLE = "https://app.exemplo.app/link?token=abc";

const EMAILS = [
  [
    "EmailVerificationEmail",
    <EmailVerificationEmail key="verify" url={URL_EXAMPLE} />,
  ],
  [
    "ExistingAccountEmail",
    <ExistingAccountEmail key="exists" url={URL_EXAMPLE} />,
  ],
  ["LoginUnlockEmail", <LoginUnlockEmail key="unlock" url={URL_EXAMPLE} />],
  [
    "PasswordNoticeEmail (changed)",
    <PasswordNoticeEmail key="changed" kind="changed" url={URL_EXAMPLE} />,
  ],
  [
    "PasswordNoticeEmail (set)",
    <PasswordNoticeEmail key="set" kind="set" url={URL_EXAMPLE} />,
  ],
  ["PasswordResetEmail", <PasswordResetEmail key="reset" url={URL_EXAMPLE} />],
] as const;

describe("the language of the account e-mails", () => {
  it("renders every template of the module", async () => {
    const exported = Object.keys(await import("./emails")).sort();
    const covered = EMAILS.map(([label]) => label.split(" ")[0]);
    expect([...new Set(covered)]).toEqual(exported);
  });

  it.each(EMAILS)("%s declares Portuguese, never English", async (_, email) => {
    const html = await render(email);
    const tags = languageTags(html);
    expect(tags.document).toContain('lang="pt-BR"');
    expect(tags.body).toContain('lang="pt-BR"');
    expect(tags.cell).toContain('lang="pt-BR"');
    expect(html).not.toContain('lang="en"');
  });
});
