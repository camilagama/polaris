import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  createContext,
  type FocusEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import {
  Block,
  BlockFooter,
  BlockHeader,
  BlockLink,
  BlockPanel,
} from "@/ui/block";
import { RetryButton } from "@/ui/retry-button";

/** The role of the person in the store: the foot of a block shows only for who has the capability of its destination. */
const HomeRole = createContext<string | null>(null);
export const HomeRoleProvider = HomeRole.Provider;

/**
 * The foot of a framed block (from 760 px): one link to the screen the block is a summary of. `link` false keeps the
 * foot's line empty (the destination needs the connection and there is none), so the block does not change height.
 */
interface HomeFooter {
  capability: string;
  href: string;
  label: string;
  link?: boolean;
  /** Also a link at the end of the body under 760 px, where the foot is not there (one way out per width). */
  inBody?: boolean;
}

/**
 * The pieces every block of the Início shares: the card that is a named region (AC-37: each block is announced as a
 * region with its title), the skeleton that keeps the height while it reads (§ 5.2 (e)) and the error with
 * "Tentar novamente" (§ 5.2).
 */

interface BlockProps {
  /** A link or a control beside the heading. */
  action?: ReactNode;
  /** Attributes of the card the page's rules read (the goal's thin strip). */
  attributes?: Record<`data-${string}`, string>;
  children: ReactNode;
  className?: string;
  /** The foot on the frame, from 760 px. */
  footer?: HomeFooter;
  /** The focus events of the whole block, to know a control of it had the focus when the block was swapped for another. */
  focus?: RetryFocus | undefined;
  id: string;
  /** The (i) beside the heading, for a block with a term or an estimate to explain (never a warning). */
  help?: { about: string; text: string };
  /** For the panel: a container the content queries by, which measures what the content has (the frame's padding is outside it). */
  panelClassName?: string;
  /** The simple card at every width: the thin strip of the goal, whose own rules lay out the heading and the content. */
  plain?: boolean;
  /** The heading of the block, a `h2`: also the name of the region. */
  title: ReactNode;
}

export function HomeBlock({
  action,
  attributes,
  children,
  className,
  focus,
  footer,
  help,
  id,
  panelClassName,
  plain = false,
  title,
}: BlockProps) {
  const role = useContext(HomeRole);
  const foot =
    footer && role !== null && hasCapabilityForRole(role, footer.capability)
      ? footer
      : null;
  const titleRow = { action, help, title };
  const focusEvents = focus ?? {};
  if (plain) {
    return (
      <Block
        {...attributes}
        {...focusEvents}
        className={cn(className)}
        compact
        headingId={id}
        variant="plain"
        {...titleRow}
      >
        {children}
      </Block>
    );
  }
  return (
    <Block
      aria-labelledby={id}
      className={cn("min-w-0", className)}
      {...attributes}
      {...focusEvents}
    >
      <BlockHeader id={id} {...titleRow} />
      <BlockPanel className={panelClassName}>
        {children}
        {foot?.inBody && foot.link !== false ? (
          <BlockLink
            className="w-fit self-end justify-self-end md:hidden"
            href={foot.href}
          >
            {foot.label}
          </BlockLink>
        ) : null}
      </BlockPanel>
      {foot ? (
        <BlockFooter>
          {foot.link === false ? null : (
            <BlockLink href={foot.href}>{foot.label}</BlockLink>
          )}
        </BlockFooter>
      ) : null}
    </Block>
  );
}

/**
 * A block that keeps, while `keep`, at least the height it had the last time it was drawn without it: the cards
 * without a connection stay as tall as the cards with figures were, whatever the foot of each one said.
 */
export function KeptHeight({
  children,
  className = "grid",
  keep,
  measure,
}: {
  children: ReactNode;
  className?: string;
  keep: boolean;
  /** The block shows what the kept height is of (the cards with figures): only then its height is taken. */
  measure: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const last = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (measure && !keep && box.current) {
      last.current = box.current.offsetHeight;
    }
  });
  const height = keep ? last.current : null;
  return (
    <div
      className={className}
      ref={box}
      style={height ? { minHeight: height } : undefined}
    >
      {children}
    </div>
  );
}

/** The focus events of "Tentar novamente": what `useFocusTitleWhenGone` listens to, to know the button had the focus when it left. */
export interface RetryFocus {
  onBlur?: ((event: FocusEvent<HTMLElement>) => void) | undefined;
  onFocus?: (() => void) | undefined;
}

/** A read that failed: what did not load and, when trying again can help, the button. */
export function BlockError({
  className,
  message,
  onBlur,
  onFocus,
  onRetry,
}: RetryFocus & {
  className?: string;
  message: string;
  onRetry: (() => void) | null;
}) {
  return (
    <Alert className={cn("max-w-xl", className)} variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle className="text-pretty">
        {onRetry ? withoutRetryAsk(message) : message}
      </AlertTitle>
      {onRetry ? (
        <AlertDescription>
          <RetryButton
            className="mt-1.5"
            onBlur={onBlur}
            onClick={onRetry}
            onFocus={onFocus}
          />
        </AlertDescription>
      ) : null}
    </Alert>
  );
}
