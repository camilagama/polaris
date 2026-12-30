import type { ReactNode, Ref } from "react";
import { Block } from "@/ui/block";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { ScreenTitle, TabTitleSlotProvider } from "./screen-title";

interface StatePanelProps {
  /** The buttons or links under the text. */
  actions?: ReactNode;
  children: ReactNode;
  /** The small line over the title ("Erro 404"). */
  eyebrow?: string;
  /** Outside the shell (no sidebar, no frame): the panel brings the color of the page and its height. */
  fullPage?: boolean;
  /** An icon beside the title (18 px, `aria-hidden`), aligned with the first line of it. */
  icon?: ReactNode;
  /** "alert" for a failure the person must hear at once; the panel is a landmark by its title either way. */
  role?: "alert";
  /** Makes the title focusable by script (`-1`), for the panel that takes the place of the page. */
  tabIndex?: -1;
  title: string;
  titleId: string;
  /** The title is where the focus goes when the panel is the whole page: a ring around the whole block would be the brightest thing on the dark screen. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * A screen of the shell that says what happened and gives the way out (v5.1): the 404, the failure of a screen, the
 * organization that did not open, the offline access that expired. One plain `Block` of 32 rem under the frame; the
 * heading is the page's `h1` (an `h2` inside a tab,
 * where the screen that holds it already has the `h1`), so the block brings no title of its own. In `fullPage` it also stands alone on the page (the failure of the whole app has no
 * shell to sit in).
 */
export function StatePanel({
  actions,
  children,
  eyebrow,
  fullPage = false,
  icon,
  role,
  tabIndex,
  title,
  titleId,
  titleRef,
}: StatePanelProps) {
  return (
    <div className={fullPage ? "min-h-dvh bg-background p-(--gutter)" : "py-2"}>
      <section
        aria-labelledby={titleId}
        className="mx-auto w-full max-w-lg"
        role={role}
      >
        <Block variant="plain">
          <div className="grid items-start gap-0.5">
            {eyebrow ? <p className={SUPPORT_CLASS}>{eyebrow}</p> : null}
            {/* the panel's title stays in the panel, not on the arrow's line of the tab it fills */}
            <TabTitleSlotProvider value={undefined}>
              <ScreenTitle
                className="flex items-start gap-2 outline-none"
                focusRing={false}
                id={titleId}
                ref={titleRef}
                tabIndex={tabIndex}
              >
                {icon ? (
                  <span className="mt-1.5 shrink-0 [&>svg]:size-4.5">
                    {icon}
                  </span>
                ) : null}
                {title}
              </ScreenTitle>
            </TabTitleSlotProvider>
          </div>
          <div className="grid gap-4">
            {children}
            {actions ? (
              <div className="flex flex-wrap items-center gap-3">{actions}</div>
            ) : null}
          </div>
        </Block>
      </section>
    </div>
  );
}
