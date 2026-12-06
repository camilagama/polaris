import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { Alert, AlertDescription } from "@/ui/alert";
import { LinkButton } from "@/ui/link-button";
import {
  ACCEPTANCE_NOTICE,
  ACCEPTANCE_NOTICE_KEEPS_INPUT,
  ACCEPTANCE_NOTICE_LINK,
} from "../legal/acceptance/acceptance-texts";
import { legalAcceptancePath } from "../lib/legal-acceptance";
import { currentReturnPath } from "../lib/sign-in-path";
import { useHasUnsentWork } from "../lib/unsent-work";

/**
 * The fixed notice for "the legal acceptance is missing" (ADR 0100): the server refused a call of this
 * page for it. It never navigates by itself and drops nothing: the screen stays as it is, the queue
 * waits. With something typed and not sent the acceptance opens in another tab, so it is not lost.
 */
export function LegalAcceptanceNotice() {
  const unsent = useHasUnsentWork();
  const href = legalAcceptancePath(currentReturnPath(window.location));
  return (
    <Alert
      aria-label="Falta aceitar os termos"
      className="mb-4 font-sans"
      data-notice="legal-acceptance"
      variant="warning"
    >
      <TriangleAlertIcon aria-hidden="true" />
      <AlertDescription stacked>
        <p>{ACCEPTANCE_NOTICE}</p>
        {unsent ? (
          <>
            <LinkButton
              aria-describedby="legal-acceptance-notice-hint"
              className="no-underline!"
              external
              href={href}
            >
              {ACCEPTANCE_NOTICE_LINK}
            </LinkButton>
            <p id="legal-acceptance-notice-hint">
              ({ACCEPTANCE_NOTICE_KEEPS_INPUT})
            </p>
          </>
        ) : (
          <LinkButton className="no-underline!" href={href}>
            {ACCEPTANCE_NOTICE_LINK}
          </LinkButton>
        )}
      </AlertDescription>
    </Alert>
  );
}
