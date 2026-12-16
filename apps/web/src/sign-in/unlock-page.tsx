import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { TextLink } from "@/ui/text-link";
import { documentTitle } from "../app-shell/navigation-model";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import {
  EntryAlert,
  EntryGate,
  EntryLinkButton,
  EntryNotice,
  EntryRetry,
  EntryScreen,
  EntryStatus,
  EntrySuccess,
  useMergedTitleRef,
} from "./entry-ui";
import {
  type LinkOutcome,
  linkOutcome,
  postAuth,
  takeFragmentToken,
} from "./password-model";
import {
  FORGOT_PASSWORD_LINK,
  failureText,
  GO_TO_SIGN_IN,
  UNLOCK_CHECKING,
  UNLOCK_DONE,
  UNLOCK_INVALID,
  UNLOCK_NO_LINK,
  UNLOCK_PAGE_TITLE,
  UNLOCK_TITLE,
} from "./password-texts";

/** `neutral`: the page was opened without its link, which is an instruction and not a failure. */
function UnlockLinkFailedBody({
  neutral = false,
  text,
}: {
  neutral?: boolean;
  text: string;
}) {
  return (
    <>
      {neutral ? (
        <EntryNotice>{text}</EntryNotice>
      ) : (
        <EntryAlert>{text}</EntryAlert>
      )}
      <EntryLinkButton href="/entrar">{GO_TO_SIGN_IN}</EntryLinkButton>
      <p className="mt-2 flex text-sm">
        <TextLink href="/esqueci-a-senha">{FORGOT_PASSWORD_LINK}</TextLink>
      </p>
    </>
  );
}

function Unlock({
  titleRef,
  token,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  token: string;
}) {
  const [state, setState] = useState<"checking" | LinkOutcome>("checking");
  const startedRef = useRef<boolean>(false);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    state === "unavailable" || state === "limit"
  );
  const shownTitle = useMergedTitleRef(focus.title, titleRef);

  const unlock = useCallback(() => {
    setState("checking");
    postAuth("/api/login-unlock", { token })
      .then((answer) => setState(linkOutcome(answer)))
      .catch(() => setState("unavailable"));
  }, [token]);

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;
      unlock();
    }
  }, [unlock]);

  // one screen for every state: the title that took the focus is the same element when the answer comes
  return (
    <EntryScreen title={UNLOCK_TITLE} titleRef={shownTitle}>
      {state === "checking" ? (
        <EntryStatus>{UNLOCK_CHECKING}</EntryStatus>
      ) : null}
      {state === "done" ? (
        <>
          <EntrySuccess>{UNLOCK_DONE}</EntrySuccess>
          <EntryLinkButton href="/entrar">{GO_TO_SIGN_IN}</EntryLinkButton>
        </>
      ) : null}
      {state === "expired" || state === "invalid" ? (
        <UnlockLinkFailedBody text={UNLOCK_INVALID} />
      ) : null}
      {state === "limit" || state === "unavailable" ? (
        <>
          <EntryAlert>
            {failureText(state === "limit" ? "limit" : "unavailable", "other")}
          </EntryAlert>
          <EntryRetry
            onBlur={focus.onBlur}
            onClick={unlock}
            onFocus={focus.onFocus}
          />
        </>
      ) : null}
    </EntryScreen>
  );
}

/**
 * `/desbloquear#token=…` (AC-64): the link of the unlock e-mail. The token leaves the address bar on the
 * first render and goes in the body of `POST /api/login-unlock`; the same link again answers "unlocked"
 * again. No challenge here, so this page keeps the policy of the app shell.
 */
export function UnlockPage() {
  const [token] = useState(() =>
    takeFragmentToken(window.location, window.history)
  );
  useEffect(() => {
    document.title = documentTitle(UNLOCK_PAGE_TITLE);
  }, []);
  return (
    <EntryGate title={UNLOCK_TITLE}>
      {(methods) =>
        token ? (
          <Unlock titleRef={methods.titleRef} token={token} />
        ) : (
          <EntryScreen title={UNLOCK_TITLE} titleRef={methods.titleRef}>
            <UnlockLinkFailedBody neutral text={UNLOCK_NO_LINK} />
          </EntryScreen>
        )
      }
    </EntryGate>
  );
}
