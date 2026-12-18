import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import { NewTabHint } from "@/ui/new-tab-hint";
import { TextLink } from "@/ui/text-link";
import { PRIVACY_LINK, TERMS_LINK } from "../sign-in/sign-in-texts";

/** The legal pages open in another tab, so nothing open in the app is lost. */
export function TermsLink() {
  return (
    <TextLink
      href={LEGAL_PATHS.terms}
      rel="noopener noreferrer"
      target="_blank"
    >
      {TERMS_LINK}
      <NewTabHint />
    </TextLink>
  );
}

export function PrivacyLink() {
  return (
    <TextLink
      href={LEGAL_PATHS.privacy}
      rel="noopener noreferrer"
      target="_blank"
    >
      {PRIVACY_LINK}
      <NewTabHint />
    </TextLink>
  );
}
