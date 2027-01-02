import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left";
import {
  type ComponentProps,
  createContext,
  type MouseEventHandler,
  type ReactNode,
  type Ref,
  useContext,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { LinkButton } from "@/ui/link-button";
import { H1_CLASS, H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";

/** Whether a screen is drawn inside a tab of another one (Configurações, Produtos, Resultado: map of navigation, § 1). */
const InTabContext = createContext(false);

/** Whether the tab this screen is drawn in is the open one: a tab kept drawn while hidden is not. */
const TabActiveContext = createContext(true);

/**
 * Draws its screens as tabs: their titles are under the title of the screen that holds them. `active` is false for a tab
 * kept drawn, hidden, while another one is open.
 */
export function TabPanelScope({
  active = true,
  children,
}: {
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <InTabContext.Provider value={true}>
      <TabActiveContext.Provider value={active}>
        {children}
      </TabActiveContext.Provider>
    </InTabContext.Provider>
  );
}

/** Whether the screen is on the open tab (always true outside tabs): what is global to the page speaks for it only then. */
export function useTabActive(): boolean {
  return useContext(TabActiveContext);
}

/** Whether this screen is a tab of another one (it then leaves the focus on the tab when it opens). */
export function useInTab(): boolean {
  return useContext(InTabContext);
}

/**
 * Where the title of the open tab goes on a phone: the element on the arrow's line, drawn by the screen that holds the
 * tabs (`null` until it is in the page). `undefined` outside that case, where the title stays where its screen draws it.
 */
const TabTitleSlotContext = createContext<HTMLElement | null | undefined>(
  undefined
);

export const TabTitleSlotProvider = TabTitleSlotContext.Provider;

/** Whether the title of this tab is drawn on the line of the arrow of the screen that holds it, not where its screen is. */
function useTitleInArrowLine(): HTMLElement | null | undefined {
  const slot = useContext(TabTitleSlotContext);
  const active = useContext(TabActiveContext);
  return active ? slot : undefined;
}

/** Set by `TitleLine`: the tab it is drawn in already carries the name of the screen, so the title is not drawn twice. */
const TabNamesTitleContext = createContext(false);

/** The h1 of a screen: one wrap rule for every title, save the hyphen on a menu button's line (the class lives in `ui/` so the gallery writes the same one). */
export const SCREEN_TITLE_CLASS = H1_CLASS;

/** The h2 of a screen drawn as a tab: same wrap rule as the title. */
export const SECTION_TITLE_CLASS = H2_CLASS;

/**
 * The title of a screen: the `h1` of the page when it stands alone, and a section title under the screen's `h1` when it
 * is a tab, as the Metas of the Resultado (one `h1` a page). `help` is the (i) of the screen (a `HelpTip`): the title and
 * the (i) are drawn on one line, the (i) after the title, and the title wraps before it pushes the (i).
 * A title with `tabIndex` is where the code moves the focus, so it draws the `focus-ring` outline, unless `focusRing` is
 * false. A title its tab hides draws none: the panel of the tab does (`ui/tabs.tsx`).
 */
export function ScreenTitle({
  className,
  focusRing = true,
  help,
  ...props
}: Omit<ComponentProps<"h1">, "className"> & {
  className?: string;
  focusRing?: boolean;
  help?: ReactNode;
}) {
  const inTab = useContext(InTabContext);
  const tabNamesIt = useContext(TabNamesTitleContext);
  const slot = useTitleInArrowLine();
  const inArrowLine = inTab && !tabNamesIt && slot !== undefined;
  let base = inTab && !inArrowLine ? H2_CLASS : H1_CLASS;
  const hidden = inTab && tabNamesIt;
  if (hidden) {
    base = `${base} sr-only`;
  } else if (focusRing && props.tabIndex !== undefined) {
    base = `${base} focus-ring`;
  }
  const merged = className ? `${base} ${className}` : base;
  const title = inTab ? (
    <h2
      className={merged}
      data-slot={hidden ? "hidden-screen-title" : undefined}
      {...props}
    />
  ) : (
    <h1 className={merged} {...props} />
  );
  const drawn = help ? (
    <div className="flex items-center gap-1">
      {title}
      {help}
    </div>
  ) : (
    title
  );
  if (inArrowLine) {
    return slot ? createPortal(drawn, slot) : null;
  }
  return drawn;
}

/** The width of the main action of a screen: the whole line under the title on a phone, its own size beside it from 760 px. */
export const TITLE_ACTION_CLASS = "w-full min-[47.5rem]:w-auto";

/**
 * The button that creates something, with `size="xl"`. On a phone the label wraps when a large font does not fit it in
 * one line, or it would widen the page; from 760 px the common height and padding come back.
 */
export const TITLE_CREATE_CLASS = `${TITLE_ACTION_CLASS} h-auto min-h-ctl-xl whitespace-normal py-1 text-center min-[47.5rem]:h-ctl-md min-[47.5rem]:min-h-0 min-[47.5rem]:whitespace-nowrap min-[47.5rem]:px-3 min-[47.5rem]:py-0 min-[47.5rem]:has-data-[icon=inline-start]:pl-2.5`;

export interface TitleBack {
  href: string;
  /** "Voltar para o histórico": the icon is all there is to see, so the name carries the destination. */
  label: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  ref?: Ref<HTMLAnchorElement>;
}

/**
 * "Voltar" of a detail screen: the arrow alone, no outline, before the title on its line. A link, since it goes to the
 * list; the 44 px touch area comes from the button it is drawn as. It has no negative margin: the container guard refuses anything that
 * leaves the column.
 */
function BackButton({ href, label, onClick, ref }: TitleBack) {
  return (
    <LinkButton
      aria-label={label}
      className="text-muted-foreground hover:text-foreground"
      data-back=""
      href={href}
      onClick={onClick}
      ref={ref}
      size="icon"
      variant="ghost"
    >
      <ArrowLeftIcon aria-hidden="true" />
    </LinkButton>
  );
}

/** The line from 760 px: the title and the action side by side, at the height of a control even when the action is missing. */
const WIDE_LINE =
  "min-[47.5rem]:flex min-[47.5rem]:min-h-ctl-md min-[47.5rem]:items-center min-[47.5rem]:justify-between min-[47.5rem]:gap-x-3";

/** The line with the refresh icon: on every width it is at the end of the title's row, the action (if any) under it on a phone. */
const REFRESH_LINE =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-3 min-[47.5rem]:flex min-[47.5rem]:min-h-ctl-md min-[47.5rem]:justify-between";

/**
 * The line of a menu button at the end of the title's row: 12 px between the title's own controls (its help icon) and the
 * button, or their 44 px touch areas overlap. The button goes under the title, still at the right, when the two do not
 * fit side by side without splitting a word: the title box starts from its longest word (`w-min`), which is only counted
 * whole with `break-word` and no automatic hyphen.
 */
const ACTION_BESIDE_LINE =
  "flex flex-wrap items-center gap-3 *:first:max-w-full *:first:grow *:first:w-min *:data-title-actions:ml-auto [&_h1]:hyphens-manual [&_h1]:[overflow-wrap:break-word] min-[47.5rem]:min-h-ctl-md";

/**
 * The line of a screen's title with its main action: under the title, as wide as the screen, on a phone, and at the
 * right of the title from 760 px. The action is never inside a card and the first control after the title in the tab order.
 * A detail screen passes `back`: the arrow stands before the title, on the same line, and the title wraps before it
 * pushes the arrow.
 * The title is drawn in the line's own place unless the screen that holds the tabs has a slot for it on its arrow's line
 * (Configurações on a phone): then the line draws only the action, if any, and takes no box without one.
 */
export function TitleLine({
  action,
  actionBeside = false,
  actionGrows = false,
  actionKeepsWidth = false,
  arrowOnFirstLine = false,
  back,
  children,
  className,
  note,
  refresh,
  tabNamesIt = false,
}: {
  action?: ReactNode;
  /**
   * The action stays at the end of the title's row on a phone, at its natural width, instead of taking a row of its own
   * under the title: for a menu button that is only a way into a few items (Ações of the sale detail), which does not
   * need the width of the screen to be reached. It goes under the title, at the same width, only when keeping it beside
   * would split a word of the title.
   */
  actionBeside?: boolean;
  /**
   * The action may say something under its button (why it is off), so from 760 px its height changes: the title stays
   * centered on the row of the buttons and does not follow the height of the line.
   */
  actionGrows?: boolean;
  /**
   * From 760 px the action box keeps the width of its content instead of shrinking with the line: its controls (the
   * period and "Atualizar" of the Resultado) do not shrink, so a shrunken box sends the last one past the panel's edge.
   * The title and its text of support give way instead: the text goes under the title.
   */
  actionKeepsWidth?: boolean;
  /**
   * With `back`, the arrow stays at the top of the line and the title is centered on a row the height of a control, so a
   * title that wraps keeps the arrow beside its first line; without it the arrow is centered on the whole title.
   */
  arrowOnFirstLine?: boolean;
  back?: TitleBack | undefined;
  children: ReactNode;
  /**
   * A width for the line itself (`REGISTRY_LIST_WIDTH` on a registry list, the receipt's 42 rem on the sale detail): the
   * action then ends at the edge of the frame instead of the edge of the page.
   */
  className?: string;
  /**
   * The text of support beside the title ("Atualizado às 09:00"), at the end of the title's own row: the time of the
   * Resultado's read. It takes no row of its own, so what is under the line does not move when the text comes and goes;
   * it goes to the next line only when the title and it do not fit side by side. Pass `null` for no text: nothing is drawn.
   */
  note?: ReactNode;
  /**
   * The "Atualizar" of Estoque. On a phone its icon stays at the end of the title's row instead of taking a row of its
   * own. From 760 px it goes to the right end of the line: before the action, one control gap from it, or alone there.
   */
  refresh?: ReactNode;
  /**
   * The tab this screen is drawn in already carries its name: the `ScreenTitle` inside stays for a screen reader only,
   * and without an action the line draws no box, so it takes no room in the grid of
   * the page. Outside a tab it does nothing.
   */
  tabNamesIt?: boolean;
}) {
  const inTab = useContext(InTabContext);
  const inArrowLine = useTitleInArrowLine() !== undefined;
  const titleHidden = inTab && (tabNamesIt || inArrowLine);
  let lineClass = `grid gap-3 ${WIDE_LINE}`;
  if (refresh) {
    lineClass = REFRESH_LINE;
  } else if (actionBeside && action) {
    lineClass = ACTION_BESIDE_LINE;
  } else if (titleHidden && !action) {
    lineClass = "contents";
  }
  const titleBox = back ? (
    <div
      className={cn(
        "flex min-w-0 gap-1",
        arrowOnFirstLine ? "items-start" : "items-center"
      )}
    >
      <BackButton {...back} />
      <div
        className={cn(
          "min-w-0",
          arrowOnFirstLine && "flex min-h-ctl-md items-center"
        )}
      >
        {children}
      </div>
    </div>
  ) : (
    children
  );
  const titleRow = actionGrows ? (
    <div className="min-w-0 min-[47.5rem]:flex min-[47.5rem]:min-h-ctl-md min-[47.5rem]:items-center">
      {titleBox}
    </div>
  ) : (
    titleBox
  );
  return (
    <TabNamesTitleContext.Provider value={tabNamesIt}>
      <div
        className={cn(
          lineClass,
          actionGrows && "min-[47.5rem]:items-start",
          className
        )}
        data-title-line=""
      >
        {note ? (
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            {titleRow}
            <p className={SUPPORT_CLASS} data-title-note="">
              {note}
            </p>
          </div>
        ) : (
          titleRow
        )}
        {refresh ? (
          // the padding keeps 12 px from the title's help icon when the title fills the line, or their touch areas overlap
          <div className="flex items-center min-[47.5rem]:ml-auto min-[47.5rem]:pl-1">
            {refresh}
          </div>
        ) : null}
        {action ? (
          <div
            className={cn(
              "grid gap-3 min-[47.5rem]:flex min-[47.5rem]:min-w-0 min-[47.5rem]:items-start min-[47.5rem]:gap-2",
              refresh
                ? "col-span-2 min-[47.5rem]:col-span-1 min-[47.5rem]:shrink-0"
                : "min-[47.5rem]:ml-auto",
              actionKeepsWidth && "min-[47.5rem]:shrink-0"
            )}
            data-title-actions=""
          >
            {action}
          </div>
        ) : null}
      </div>
    </TabNamesTitleContext.Provider>
  );
}
