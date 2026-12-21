import ChevronRightIcon from "lucide-react/dist/esm/icons/chevron-right";
import PackageIcon from "lucide-react/dist/esm/icons/package";
import SmartphoneIcon from "lucide-react/dist/esm/icons/smartphone";
import TagIcon from "lucide-react/dist/esm/icons/tag";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { cn } from "@/lib/utils";
import { Block as UiBlock } from "@/ui/block";
import { SUPPORT_CLASS } from "@/ui/title-class";
import {
  type AttentionLine,
  attentionLines,
  type BalancesPage,
} from "./home-model";
import { HomeBlock, type RetryFocus } from "./home-parts";
import type { Block } from "./use-home";

/** The icon of a line, in a square: the warning tone for what blocks a figure or a sale, neutral for the stock. */
const LINE_ICON: Record<
  AttentionLine["id"],
  { icon: typeof TagIcon; tone: "neutral" | "warning" }
> = {
  device: { icon: SmartphoneIcon, tone: "warning" },
  "low-stock": { icon: PackageIcon, tone: "neutral" },
  "unknown-cost": { icon: TagIcon, tone: "warning" },
  "without-stock": { icon: PackageIcon, tone: "neutral" },
};

function IconSquare({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "neutral" | "warning";
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-md",
        tone === "warning"
          ? "bg-warning/10 text-warning"
          : "bg-muted text-foreground"
      )}
      data-attention-tone={tone}
    >
      {children}
    </span>
  );
}

function LineIcon({ id }: { id: AttentionLine["id"] }) {
  const { icon: Icon, tone } = LINE_ICON[id];
  return (
    <IconSquare tone={tone}>
      <Icon className="size-4" />
    </IconSquare>
  );
}

/** The text of a line and, when it has one, its second line; the same in the row of one line and in the list of the block. */
function LineText({ line }: { line: AttentionLine }) {
  return (
    <span className="grid min-w-0 flex-1 gap-0.5" data-attention-text="">
      <span className="text-pretty font-medium">{line.text}</span>
      {line.next ? (
        <span className="text-muted-foreground text-xs">{line.next}</span>
      ) : null}
    </span>
  );
}

const LINE_BASE_CLASS =
  "flex min-h-[3.25rem] items-center gap-3 py-2 hover:bg-muted/60";

const LINE_CLASS = `focus-ring rounded-sm ${LINE_BASE_CLASS}`;

/** The row alone takes the card's side padding back (`-mx`) so the hover runs edge to edge and the card clips its corner; the ring goes inside and follows the card's own radius, since the card clips what falls outside. */
const ROW_LINK_CLASS = `focus-ring-inset -mx-(--card-spacing) rounded-xl px-(--card-spacing) ${LINE_BASE_CLASS}`;

/**
 * One line alone is a row of navigation, not a block: no frame, no panel and no title, since the line already says what
 * needs doing, and the whole line is the link (the same shape as a line of the block of two or three). It is not the
 * `ActionStrip`, the summary with numbers. The warning triangle leads it, and the region keeps the name "Precisa de ação"
 * for a screen reader.
 */
function AttentionLinkRow({
  focus,
  line,
}: {
  focus: RetryFocus | undefined;
  line: AttentionLine;
}) {
  return (
    <UiBlock
      aria-label="Precisa de ação"
      className="gap-0 py-0"
      data-attention-strip=""
      id="home-attention"
      role="region"
      variant="plain"
      {...focus}
    >
      <a className={ROW_LINK_CLASS} href={line.href}>
        <IconSquare tone="warning">
          <TriangleAlertIcon className="size-4" />
        </IconSquare>
        <LineText line={line} />
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      </a>
    </UiBlock>
  );
}

type AttentionStock = Block<{
  lowStock?: BalancesPage | null | undefined;
  unknownCost: BalancesPage | null;
  withoutStock: BalancesPage;
}>;

/** The lines of the block from what the page reads: the page calls it once and hands the result to the block and to the focus that follows it. */
export function attentionLinesOf({
  refused,
  soldWithoutCost,
  stock,
}: {
  refused: number;
  soldWithoutCost: number | null;
  stock: AttentionStock;
}): AttentionLine[] {
  const read = stock.status === "ready" ? stock.data : null;
  return attentionLines({
    lowStock: read?.lowStock ?? null,
    refused,
    soldWithoutCost,
    unknownCost: read?.unknownCost ?? null,
    withoutStock: read?.withoutStock ?? null,
  });
}

/**
 * "Precisa de ação" (AC-12 to AC-15), just under "Nova venda" and only when there is something to do: at most three
 * lines by priority, each a link to where it is resolved, with its icon in a square and what needs doing, with its
 * number; the cost line alone keeps its second line ("Informe para as próximas vendas."), the screen of the others says
 * what to do. The lines come ready from `attentionLinesOf`. One line alone is a row of navigation (`AttentionLinkRow`),
 * two or more are the block. The device line comes from the local summary and shows without the stock's reads. With
 * nothing to do the block is not there; what the check of the
 * stock says (reading, failed) is `AttentionNotes`, under
 * the KPI cards.
 */
export function AttentionBlock({
  focus,
  lines,
}: {
  /** The focus events of the whole block, to know a line of it had the focus when the stock's lines left the page. */
  focus?: RetryFocus | undefined;
  lines: AttentionLine[];
}) {
  if (lines.length === 0) {
    return null;
  }
  const [only] = lines;
  if (only && lines.length === 1) {
    return <AttentionLinkRow focus={focus} line={only} />;
  }
  return (
    <HomeBlock
      focus={focus}
      id="home-attention"
      title={
        <span className="inline-flex items-center gap-2">
          <TriangleAlertIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-warning"
          />
          Precisa de ação
        </span>
      }
    >
      <ul className="grid min-w-0">
        {lines.map((line) => (
          <li className="min-w-0 border-t first:border-t-0" key={line.id}>
            <a className={LINE_CLASS} href={line.href}>
              <LineIcon id={line.id} />
              <LineText line={line} />
              <ChevronRightIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </a>
          </li>
        ))}
      </ul>
    </HomeBlock>
  );
}

/**
 * What the check of the stock says when it has no lines to show: a discreet line under the KPI cards. Reading or failed
 * (§ 5.2 (c)); nothing when it answered (the lines, or nothing to do), and nothing without a connection (the stock is
 * not read then, and the line under the title already says the connection is missing).
 */
export function AttentionNotes({ stock }: { stock: Block<unknown> }) {
  if (stock.status === "loading") {
    return (
      <p className={SUPPORT_CLASS} role="status">
        Conferindo o estoque…
      </p>
    );
  }
  if (stock.status === "error") {
    return (
      <p className={SUPPORT_CLASS}>Avisos do estoque indisponíveis agora.</p>
    );
  }
  return null;
}
