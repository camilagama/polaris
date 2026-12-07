import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "./block";
import { ListNoticeBody } from "./list-notice";
import { ListTotalFooter } from "./list-total-footer";
import { RowTile } from "./row-tile";
import { SlowReadNote } from "./slow-read-note";
import { SUPPORT_CLASS } from "./title-class";

/** One node, never a list of them: the block has room for one action. */
type SingleNode = Exclude<ReactNode, Iterable<ReactNode>>;

/**
 * What the panel shows. A list with nothing at all and a list that failed to load are not states of this piece: the
 * screen draws the `EmptyState` or the unframed warning in its place. A list whose total must stay on screen when a
 * search, a filter or a period left no rows (the sales history, "R$ 0,00") says it with `filtered-empty`.
 */
type ListBlockStateProps =
  | { emptyNotice?: ReactNode; skeleton?: ReactNode; state: "rows" }
  | { emptyNotice?: ReactNode; skeleton: ReactNode; state: "loading" }
  | { emptyNotice: ReactNode; skeleton?: ReactNode; state: "filtered-empty" };

type ListBlockProps = ListBlockStateProps & {
  action?: SingleNode;
  /** The `ListBlock.Header`, the `ListBlock.Row`s, the `ListBlock.More` and the `ListBlock.Total`, as direct children: one wrapped in a component or a fragment is taken for a row. */
  children?: ReactNode;
  className?: string | undefined;
  /** "1.248 produtos": the support text beside the title, announced when it changes. Empty while it is unknown, and the block drops it by itself while loading (keeping its width on a phone, so the header wraps the same way once the text arrives). Left out (undefined) by a list that never has one: with no action either, and outside loading, the paragraph and its reserved width are not drawn. */
  count?: string | undefined;
  help?: ComponentProps<typeof BlockHeader>["help"];
  id?: string;
  /** How many times the `skeleton` is drawn while loading. */
  skeletonRows?: number;
  title: ReactNode;
};

const EDGE = "px-2.5 md:px-4";

/**
 * The title row starts on the same vertical as the text of the rows: the same 10 px on a phone, and from 760 px the
 * 12 px the frame's header already adds plus 4 px, the 16 px of the rows less the 4 px of the frame's own padding. The
 * right side keeps its edge: the count there ends where the row's trailing control does.
 */
const HEADER_EDGE =
  "border-border border-b py-3 pr-3 pl-2.5 md:border-b-0 md:py-0 md:pr-0 md:pl-1";

/** The column header: the first line of the panel, and it scrolls sideways with the rows. */
function ListBlockHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 bg-muted/30 py-2 font-medium",
        SUPPORT_CLASS,
        EDGE,
        className
      )}
      data-list-block-header=""
      {...props}
    />
  );
}

/** One row of the list, edge to edge; `tile` is the 16 px icon of what the row is. */
function ListBlockRow({
  children,
  className,
  tile,
  ...props
}: Omit<ComponentProps<"li">, "role"> & { tile?: ReactNode }) {
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-3 py-3 has-[a:active,button:active]:bg-muted/60",
        EDGE,
        className
      )}
      data-list-block-row=""
      {...props}
    >
      {tile === undefined ? null : <RowTile>{tile}</RowTile>}
      {children}
    </li>
  );
}

/** The total of what is on the screen: always the last line of the panel, wherever it is among the children. */
function ListBlockTotal(props: ComponentProps<typeof ListTotalFooter>) {
  return <ListTotalFooter {...props} />;
}

/** What loads the next page of the list: the last line before the total, centered in the frame, as wide as the frame on a phone. */
function ListBlockMore({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn("flex justify-center py-2 max-md:*:w-full", EDGE)}
      data-list-block-more=""
    >
      {children}
    </div>
  );
}

/** Whether the content is wider than the box: only then the box is a stop of the keyboard, so it can be scrolled without a pointer. */
function useOverflowX() {
  const ref = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (box === null) {
      return;
    }
    const measure = () => setOverflows(box.scrollWidth > box.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) {
      observer.observe(box.firstElementChild);
    }
    return () => observer.disconnect();
  }, []);
  return { overflows, ref };
}

/**
 * The right edge of what the row menu draws: its rightmost dot, not the 36 px button that holds them. The dots are
 * not in left-to-right order in the SVG (the icon draws the middle one first and the left one last), so the
 * rightmost is taken by position.
 */
function menuGlyphRight(block: Element) {
  const icon = block.querySelector(
    "[data-list-block-row] [aria-haspopup='menu'] svg"
  );
  if (!icon) {
    return;
  }
  const dots = Array.from(icon.querySelectorAll("circle"));
  if (dots.length === 0) {
    return icon.getBoundingClientRect().right;
  }
  return Math.max(...dots.map((dot) => dot.getBoundingClientRect().right));
}

/**
 * Where the count sits below 760 px. Sharing the line with the title it ends on the vertical where the "…" of the
 * rows ends: it stops short of the right edge of its box by the measured `--count-inset`, as padding that never
 * exceeds the room the text leaves in the box, so the box and the wrap do not change (0 when the rows have no menu).
 * Once it dropped under the title it starts at the title's vertical. The wrap is decided by the width reserved for
 * the count, so only the browser's layout knows which of the two it is.
 */
function useCountPlace(active: boolean, rowCount: number, count: string) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [onOwnLine, setOnOwnLine] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    const header = element?.closest<HTMLElement>('[data-slot="block-header"]');
    const title = header?.firstElementChild;
    if (!(active && element && header && title)) {
      return;
    }
    const measure = () => {
      if (header.clientWidth === 0) {
        return;
      }
      const box = element.getBoundingClientRect();
      const onOwnLineNow = box.top >= title.getBoundingClientRect().bottom - 1;
      const glyph = onOwnLineNow
        ? undefined
        : menuGlyphRight(element.closest("[data-list-block]") ?? header);
      const text = new Range();
      text.selectNodeContents(element);
      const room = Math.max(0, box.width - text.getBoundingClientRect().width);
      const inset =
        glyph === undefined
          ? 0
          : Math.min(
              room,
              Math.max(0, Math.round((box.right - glyph) * 10) / 10)
            );
      element.style.setProperty("--count-inset", `${inset}px`);
      setOnOwnLine(onOwnLineNow);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(title);
    return () => observer.disconnect();
  }, [active, count, rowCount]);
  return { onOwnLine, ref };
}

function sortParts(children: ReactNode) {
  const header: ReactNode[] = [];
  const rows: ReactNode[] = [];
  const more: ReactNode[] = [];
  const total: ReactNode[] = [];
  for (const child of Children.toArray(children)) {
    const type = isValidElement(child) ? child.type : null;
    if (type === ListBlockHeader) {
      header.push(child);
    } else if (type === ListBlockMore) {
      more.push(child);
    } else if (type === ListBlockTotal) {
      total.push(child);
    } else {
      rows.push(child);
    }
  }
  return { header, more, rows, total };
}

/**
 * The slow-read line below 760 px, where the count's slot cannot hold it beside the title: a line of its own after the
 * last skeleton row, reserved (empty) from the first frame so the line arriving moves nothing. From 760 px it is
 * `display: none`, so it is neither drawn nor read, and the count's slot says it instead. A live region, because the
 * skeleton above it is `aria-hidden`.
 */
function SlowReadLine() {
  return (
    <p
      aria-live="polite"
      className={cn("box-content min-h-5 px-2.5 pb-3 md:hidden", SUPPORT_CLASS)}
      data-list-slow-read=""
    >
      <SlowReadNote announce={false} />
    </p>
  );
}

function Body({
  headingId,
  props,
  rows,
  slowLine,
}: {
  headingId: string;
  props: ListBlockStateProps & { skeletonRows: number };
  rows: ReactNode[];
  slowLine: boolean;
}) {
  if (props.state === "loading") {
    return (
      <div>
        <div aria-hidden="true" className="divide-y divide-border">
          {Array.from(new Array(props.skeletonRows).keys()).map((slot) => (
            <div className={cn("py-3", EDGE)} key={slot}>
              {props.skeleton}
            </div>
          ))}
        </div>
        {slowLine ? <SlowReadLine /> : null}
      </div>
    );
  }
  if (props.state === "filtered-empty") {
    return (
      <div className="py-6" data-list-block-notice="">
        <ListNoticeBody>{props.emptyNotice}</ListNoticeBody>
      </div>
    );
  }
  return rows.length === 0 ? null : (
    <ul aria-labelledby={headingId} className="divide-y divide-border">
      {rows}
    </ul>
  );
}

/**
 * A list or a table on the frame of the Início: the title (an `h2` that names the region), the count at its side and
 * the one action, then a panel with no padding whose lines run edge to edge. Below 760 px it is the card as before,
 * the title and the count as its first line. The header, the rows and the total are parts, and the total is last
 * in every state, so the box keeps its height when a search empties the rows.
 */
function ListBlockRoot({
  action,
  children,
  className,
  count,
  help,
  id,
  skeletonRows = 3,
  title,
  ...stateProps
}: ListBlockProps) {
  const generated = useId();
  const headingId = id ?? generated;
  const { header, more, rows, total } = sortParts(children);
  const { overflows, ref } = useOverflowX();
  const loading = stateProps.state === "loading";
  const showCount = count !== undefined || action;
  const countPlace = useCountPlace(
    Boolean(showCount) && !action,
    rows.length,
    count ?? ""
  );
  return (
    <Block
      aria-labelledby={headingId}
      className={cn(
        "min-w-0 gap-0 p-0 md:gap-(--frame-gap) md:p-(--frame-gap)",
        className
      )}
      data-list-block=""
      data-state={stateProps.state}
    >
      <BlockHeader
        action={action}
        aside={
          showCount ? (
            <p
              aria-live="polite"
              className={cn(
                "min-h-5",
                SUPPORT_CLASS,
                "md:text-right",
                action
                  ? ["max-md:grow", loading ? "min-w-28" : "md:min-w-28"]
                  : [
                      "min-w-28",
                      !countPlace.onOwnLine &&
                        "max-md:pr-(--count-inset) max-md:text-right",
                    ]
              )}
              data-list-count=""
              ref={countPlace.ref}
            >
              {loading ? (
                <SlowReadNote announce={false} className="max-md:hidden" />
              ) : (
                (count ?? "")
              )}
            </p>
          ) : undefined
        }
        className={HEADER_EDGE}
        help={help}
        id={headingId}
        title={title}
      />
      <BlockPanel className="gap-0 overflow-hidden md:p-0">
        <p className="sr-only" role="status">
          {stateProps.state === "loading" ? "Carregando…" : ""}
        </p>
        <div
          className="focus-ring-inset min-w-0 overflow-x-auto"
          data-list-block-scroll=""
          ref={ref}
          {...(overflows
            ? { "aria-labelledby": headingId, role: "group", tabIndex: 0 }
            : {})}
        >
          <div className="w-fit min-w-full divide-y divide-border">
            {header}
            <Body
              headingId={headingId}
              props={{ ...stateProps, skeletonRows }}
              rows={rows}
              slowLine={Boolean(showCount)}
            />
            {more}
            {total}
          </div>
        </div>
      </BlockPanel>
    </Block>
  );
}

const ListBlock = Object.assign(ListBlockRoot, {
  Header: ListBlockHeader,
  More: ListBlockMore,
  Row: ListBlockRow,
  Total: ListBlockTotal,
});

export { ListBlock, type ListBlockProps };
