// @vitest-environment happy-dom
import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { NEW_TAB_HINT } from "@/ui/new-tab-hint";
import { PRIVACY_LINK, TERMS_LINK } from "../sign-in/sign-in-texts";
import { PrivacyLink, TermsLink } from "./legal-links";

afterEach(cleanup);

const CASES: [string, ReactElement, string, string][] = [
  ["Termos de Uso", <TermsLink />, TERMS_LINK, LEGAL_PATHS.terms],
  [
    "Política de Privacidade",
    <PrivacyLink />,
    PRIVACY_LINK,
    LEGAL_PATHS.privacy,
  ],
];

describe("os links dos documentos legais", () => {
  it.each(CASES)(
    "%s abre o documento em outra aba",
    (_name, element, text, href) => {
      render(element);
      const link = screen.getByRole("link", {
        name: `${text} (${NEW_TAB_HINT})`,
      });
      expect(link.getAttribute("href")).toBe(href);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  );
});
