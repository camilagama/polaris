import { type RefObject, useEffect, useRef } from "react";
import { HideValuesButton } from "@/ui/hidden-values";
import { Brand } from "@/ui/logo";
import { SidebarTrigger } from "@/ui/sidebar";
import type { CurrentOrganization } from "../lib/current-organization";
import { type Logout, LogoutNotices } from "../offline/runtime/logout-control";
import { useOfflineRuntime } from "../offline/runtime/runtime-context";
import { SyncStatus } from "../offline/runtime/sync-status";
import { StoreMenu } from "./store-card";

/**
 * The header of every screen of the shell, across the whole width: 48 px on the phone and 56 px from 760 px
 * (`--app-header`, the one source of its height), opaque in the color of the sidebar, which starts under it, so the two
 * read as one frame. The brand is always here and the button that folds the column is beside it: folding changes the
 * column, never the header. It carries what belongs to the
 * session and nothing that changes its height: the state chip (it shrinks to an ellipsis, the whole sentence in its
 * accessible name), "Esconder valores" (the choice is of the device and holds on every screen, so its button is
 * here, as an icon at every width) and the menu of the store and of the account (Ajuda e contato is in the sidebar).
 * The title of the screen stays the `h1` of the page, and the notices stay at the top of `main`.
 */
export function ShellHeader({
  email,
  logout,
  onlineOnly,
  organization,
  showChip = true,
  trigger,
}: {
  email: string | null;
  logout: Logout;
  onlineOnly: boolean;
  organization: CurrentOrganization | null;
  /** False while the page says the store did not open: a chip of "Preparando" would contradict it. */
  showChip?: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <header
      className="@container/header sticky top-0 z-20 h-(--app-header) shrink-0 bg-sidebar text-sidebar-foreground"
      data-app-header=""
    >
      {/* the header measures its own width: with a very large text the window is narrow, and then it keeps
          only the initials of the store and tighter room, so nothing passes its edge */}
      <div className="flex h-full items-center @max-[16.5rem]/header:gap-1 gap-2 pr-2 pl-(--gutter) md:@max-[30rem]/header:px-2 md:pr-4 md:pl-4">
        {/* the longest chip text ("Envio pausado", "Ocupado · 999") needs a header of 19.72 rem beside the word,
            the eye (2.5 rem below 47.5 rem) and the account: below 19.75 rem the mark stays and the name is still the
            link's, for the screen reader */}
        <Brand
          className="shrink-0 text-foreground"
          href="/"
          nameClassName="@max-[19.75rem]/header:sr-only"
          variant="compact"
        />
        {/* from 1024 px, beside the brand: only the options of the column fold, never the brand */}
        <SidebarTrigger />
        <div className="ml-auto flex min-w-0 items-center @max-[16.5rem]/header:gap-1 gap-2 md:@max-[30rem]/header:gap-1 md:gap-3">
          {showChip ? <SyncStatus onlineOnly={onlineOnly} /> : null}
          <HideValuesButton />
          <StoreMenu
            email={email}
            logout={logout}
            organization={organization}
            trigger={trigger}
          />
        </div>
      </div>
    </header>
  );
}

/**
 * What "Sair" answers (the dialog of the work this device would lose, a failure, "Saindo…"), drawn under the header
 * over the page, never pushing it: the menu that holds "Sair" closes on the click. A failure is said (`role="alert"`)
 * and the focus waits on the button of the menu; the dialog takes the focus itself and gives it back to the button when
 * it goes away without leaving. Its effects run after the ones of the notices (it is their parent), so they win.
 */
export function ShellLogoutNotices({
  endsWithoutRuntime = false,
  logout,
  trigger,
}: {
  endsWithoutRuntime?: boolean;
  logout: Logout;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const runtime = useOfflineRuntime();
  const { blocked, busy, message } = logout;
  useEffect(() => {
    if (message !== null) {
      trigger.current?.focus();
    }
  }, [message, trigger]);
  const hadDialog = useRef<boolean>(false);
  useEffect(() => {
    if (blocked) {
      hadDialog.current = true;
    } else if (hadDialog.current) {
      hadDialog.current = false;
      trigger.current?.focus();
    }
  }, [blocked, trigger]);
  if (!(runtime || endsWithoutRuntime)) {
    return null;
  }
  const shown = busy || message !== null || blocked !== null;
  return (
    <div
      className={
        shown
          ? "fixed top-[calc(var(--app-header)+0.5rem)] right-2 left-2 z-30 grid max-h-[calc(100dvh-var(--app-header)-var(--app-bottom-bar,0rem)-1rem)] gap-2 overflow-y-auto p-1 md:left-auto md:w-[min(26rem,100%-2rem)] [&>[data-slot=alert]]:bg-popover [&>[data-slot=alert]]:shadow-md [&>p]:rounded-lg [&>p]:bg-popover [&>p]:p-3 [&>p]:shadow-md [&>p]:ring-1 [&>p]:ring-foreground/[0.06] [&_[data-slot=card]]:shadow-lg"
          : "contents"
      }
      data-logout-notices=""
    >
      <LogoutNotices logout={logout} />
    </div>
  );
}
