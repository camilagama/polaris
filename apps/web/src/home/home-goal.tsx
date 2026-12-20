import type { GoalReadModel } from "@polaris/contracts";
import ArrowRightIcon from "lucide-react/dist/esm/icons/arrow-right";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import {
  BlockActionSkeleton,
  BlockSentenceSkeleton,
  BlockSkeleton,
} from "@/ui/block-skeleton";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/ui/empty";
import { Figure, TightDecimal } from "@/ui/figure";
import { MoneyText } from "@/ui/hidden-values";
import { LinkButton } from "@/ui/link-button";
import { Money } from "@/ui/money";
import { PaceLine } from "@/ui/pace-line";
import { OnDemandRingChart } from "@/ui/charts/on-demand";
import {
  formatGoalPercent,
  formatGoalValue,
  goalProgressWidth,
  goalTitle,
  groupGoals,
} from "../dashboard/goal-model";
import {
  type GoalPace,
  goalPace,
  goalPaceLine,
  goalPaceSpoken,
} from "../dashboard/goal-pace";
import {
  MASKED_SPOKEN,
  maskMoney,
  useHiddenValues,
} from "../lib/hidden-values";
import {
  type GoalProjection,
  type GoalView,
  goalDaysLeftText,
  endedInPastMonth,
  goalPeriodShort,
  monthTitle,
  type OfflineGoal,
  orderGoalsByProximity,
  pastGoalSummary,
  RHYTHM_DAYS,
} from "./home-model";
import { GoalSlides, GoalStepper, useGoalPosition } from "./goal-carousel";
import { BlockError, HomeBlock, type RetryFocus } from "./home-parts";
import type { Block as ReadBlock } from "./use-home";
import { SUPPORT_CLASS } from "@/ui/title-class";

/**
 * The goal of the Início (AC-10, AC-11, § 5.3): the active one nearest to being reached (or each of them, one at a time,
 * when there are several), the one that just settled, or the way to set one. Goals are set and changed on the Resultado: the links take the person there.
 */

const DEFINE_GOAL_TEXT = "Definir meta";

/**
 * With no goal the card has the frame of its neighbours, with the title, the sentence and "Definir meta" at every width;
 * from 960 px it is a card of the pair of the map, as tall as it (`data-goal-strip` marks it for the tests).
 */
const STRIP_ATTRIBUTES = { "data-goal-strip": "" } as const;

/** The body of the card with no goal: from 960 px it takes the room the map's height leaves, with what it says right under the title. */
function StripBody({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid @min-[60rem]/home:grow content-start gap-(--card-spacing)">
      {children}
    </div>
  );
}

/**
 * The panel of the goal in error keeps, from `md`, the height the panel has with a typical active goal (12.5 rem: the
 * title block, the 7 rem ring and the panel padding), so the card does not jump when "Tentar novamente" reads it. With
 * the projection the panel with data still fits in it; a long name (2 or more lines) may leave the panel with data
 * taller than this, and then the card grows when it leaves the error (accepted).
 */
const ERROR_PANEL_CLASS = "md:min-h-50";

const GOAL_FOOTER = {
  capability: "goal:manage",
  href: "/dashboard?aba=metas",
  label: "Ver as metas",
} as const;

/**
 * The one way out of the card per width: to the Metas tab, saying how many goals are active when there is more than
 * one. The foot is not there under 760 px, so with more than one goal the same link ends the body there.
 */
const goalFooter = (others: number) =>
  others > 0
    ? { ...GOAL_FOOTER, inBody: true, label: `Ver as ${others + 1} metas` }
    : GOAL_FOOTER;

/**
 * The side of the ring of the goal and the width of its arc (v7 § 3 item 9), in pixels at the default 16 px letter:
 * the ring is 7 rem, the arc 0.625 rem and the margin 0.5 rem, so it grows with the letter of the person.
 */
const RING_SIZE = 112;
const RING_WIDTH = 10;

/** The hole of the ring in rem (7 rem, less an arc and a margin on each side), and the room kept from the arc, in pixels. */
const HOLE_REM = 4.75;
const HOLE_ROOM = 4;
/** What a character of Geist Mono takes, in em. */
const MONO_ADVANCE = 0.6;

/**
 * The size of the percent: `text-xl` at most, and less when the text written would not fit the hole (the hole minus
 * the room, over the advance of its characters); never under 0.875 rem. It follows the letter because the hole does.
 * The comma counts with the whole advance although it is drawn pulled in: the size that would follow from the pulled-in
 * width has an advance of a fraction of a pixel that some browsers round up per character, and the text would cross the
 * room kept from the arc.
 */
function percentFontSize(percent: string): string {
  const fit = `calc((${HOLE_REM}rem - ${HOLE_ROOM}px) / ${Number((MONO_ADVANCE * percent.length).toFixed(2))})`;
  return `max(0.875rem, min(1.25rem, ${fit}))`;
}

/**
 * The color of the ring: the color of the entity the goal measures (v7 § 5), green for the sales (net sales and number
 * of sales) on the first tone of the green ramp, indigo for the estimated result on a faint tone of its own.
 */
function ringColors(kind: GoalReadModel["kind"]): {
  color: "var(--chart-result)" | "var(--chart-sales)";
  track: string;
} {
  return kind === "operating_result"
    ? {
        color: "var(--chart-result)",
        track: "color-mix(in oklch, var(--chart-result) 18%, var(--card))",
      }
    : { color: "var(--chart-sales)", track: "var(--chart-heat-1)" };
}

/**
 * The ring with the percent in its hole. The drawing (Bklit UI's `RingChart`, from the charts chunk) is `aria-hidden`;
 * the box is one image whose name says it in words ("53,4% da meta: R$ 2.670,60 de R$ 5.000,00"), with the amounts
 * hidden when the values are. Until the chunk arrives (or when it cannot) the hole with the percent stands alone.
 */
function GoalRing({
  goal,
  pace,
  percent,
  spoken,
  width,
}: {
  goal: GoalReadModel;
  pace: GoalPace | null;
  percent: string;
  spoken: string;
  width: number;
}) {
  const [hidden] = useHiddenValues();
  return (
    <div
      aria-label={hidden ? maskMoney(spoken, MASKED_SPOKEN) : spoken}
      className="relative grid size-28 shrink-0 place-items-center"
      data-goal-ring=""
      role="img"
    >
      <OnDemandRingChart
        className="col-start-1 row-start-1"
        fluid
        progress={width / 100}
        size={RING_SIZE}
        {...(pace ? { marker: pace.position / 100 } : {})}
        strokeWidth={RING_WIDTH}
        {...ringColors(goal.kind)}
      />
      <span
        aria-hidden="true"
        className="col-start-1 row-start-1 grid justify-items-center gap-0.5 text-center"
      >
        <span
          className="font-semibold leading-6"
          style={{ fontSize: percentFontSize(percent) }}
        >
          <Figure>
            <TightDecimal text={percent} />
          </Figure>
        </span>
        <span className="text-muted-foreground text-xs">da meta</span>
      </span>
    </div>
  );
}

function goalState(goal: GoalReadModel): string | null {
  const { progress } = goal;
  if (goal.paused) {
    return "Pausada pelo plano: não é medida";
  }
  if (progress?.reached) {
    return "Meta atingida";
  }
  if (progress?.periodEnded) {
    return "O período desta meta acabou.";
  }
  return null;
}

/** What the (i) of the goal says of its estimate: the rhythm it is made of. */
const PROJECTION_HELP = `Estimativa: a média dos últimos ${RHYTHM_DAYS} dias repetida até o fim da meta.`;

/** What it says of the mark on the ring. */
const PACE_HELP =
  "O traço marca onde a meta estaria hoje se as vendas fossem iguais todos os dias.";

export function goalHelpText(
  projection: GoalProjection | null,
  pace: GoalPace | null
): string | null {
  const parts = [projection ? PROJECTION_HELP : null, pace ? PACE_HELP : null];
  const text = parts.filter(Boolean).join(" ");
  return text === "" ? null : text;
}

/** The estimate under the amounts (v7 § 3 item 9): where the current rhythm takes the goal. */
function ProjectionLine({ projection }: { projection: GoalProjection }) {
  if (projection.kind === "no_sales") {
    return (
      <p
        className={cn(SUPPORT_CLASS, "mt-1.5")}
        data-goal-projection="sem-venda"
      >
        Sem vendas nos últimos {RHYTHM_DAYS} dias para{"\u00a0"}estimar.
      </p>
    );
  }
  if (projection.kind === "reaches") {
    return (
      <p className="mt-1.5 text-support" data-goal-projection="batida">
        No ritmo atual, a meta deve ser batida{" "}
        {projection.onLastDay ? "até" : "em"} {projection.on}.
      </p>
    );
  }
  return (
    <p className="mt-1.5 text-support" data-goal-projection="">
      No ritmo atual, deve chegar a{" "}
      <span className="font-medium">
        <MoneyText inline text={projection.value} />
      </span>{" "}
      em {projection.on}.
    </p>
  );
}

/** The figure of the block: an amount takes the cut of every highlighted number (the small "R$" and cents), a count is a `Figure`. */
function GoalFigure({ goal, text }: { goal: GoalReadModel; text: string }) {
  return goal.kind === "sale_count" ? (
    <Figure>{text}</Figure>
  ) : (
    <Money size="md" split text={text} />
  );
}

function ActiveGoal({
  daysLeft = null,
  goal,
  projection = null,
  today = null,
}: {
  /** "faltam 6 dias", with a connection only. */
  daysLeft?: string | null;
  goal: GoalReadModel;
  /** The estimate by the rhythm of the last `RHYTHM_DAYS` days, with a connection and the daily series only. */
  projection?: GoalProjection | null;
  /** The store's today, for the mark of the pace; null while the figures are not read (no mark, no word). */
  today?: string | null;
}) {
  const { progress } = goal;
  const state = goalState(goal);
  const pace = goalPace(goal, today);
  const measured = state === null;
  const period = goalPeriodShort(goal);
  return (
    <>
      <div className="grid gap-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          {goalTitle(goal)}
          {goal.paused ? (
            <Badge variant="warning">Pausada pelo plano</Badge>
          ) : null}
        </p>
        <p className={SUPPORT_CLASS}>
          {daysLeft ? `${period} · ${daysLeft}` : period}
        </p>
      </div>
      {progress && !goal.paused ? (
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-4">
          <GoalRing
            goal={goal}
            percent={formatGoalPercent(progress.percent)}
            pace={pace}
            spoken={`${formatGoalPercent(progress.percent)} da meta: ${formatGoalValue(goal.kind, progress.value)} de ${formatGoalValue(goal.kind, goal.target)}${pace ? `. ${goalPaceSpoken(pace)}` : ""}`}
            width={goalProgressWidth(progress.percent)}
          />
          <div className="grid min-w-30 grow basis-30 gap-0.5">
            <p className="font-semibold text-value-md leading-7 tracking-tight">
              <GoalFigure
                text={formatGoalValue(goal.kind, progress.value)}
                goal={goal}
              />
            </p>
            <p className={SUPPORT_CLASS}>
              <MoneyText
                inline
                text={`de ${formatGoalValue(goal.kind, goal.target)}`}
              />
            </p>
            {measured ? <PaceLine {...goalPaceLine(pace)} /> : null}
            {projection ? <ProjectionLine projection={projection} /> : null}
          </div>
        </div>
      ) : null}
      {state ? <p className="text-support">{state}</p> : null}
    </>
  );
}

/** No goal: the title of the block and the way to set one, nothing else (the button says what the sentence did). */
function NoGoal() {
  return (
    <StripBody>
      <p className={cn(SUPPORT_CLASS, "text-pretty")}>
        Defina quanto quer vender no mês e acompanhe aqui.
      </p>
      <LinkButton
        className="w-fit max-md:h-ctl-lg"
        href="/dashboard?meta=nova"
        variant="outline"
      >
        {DEFINE_GOAL_TEXT}
      </LinkButton>
    </StripBody>
  );
}

/** A goal kept on the device whose period ended: its result is the server's to say (§ 7.3), so no percent. */
function EndedGoal({ goal }: { goal: GoalReadModel }) {
  return (
    <>
      <div className="grid gap-0.5">
        <p className="font-medium">{goalTitle(goal)}</p>
        <p className={SUPPORT_CLASS}>{goalPeriodShort(goal)}</p>
      </div>
      <p className="text-support">
        Esta meta terminou. O resultado sai com conexão.
      </p>
    </>
  );
}

/**
 * The goal of a month that is over, read in the next one: the card is about the month now, which has no goal yet, and
 * the past one is one line under it (a "Não atingida" badge of a closed month would read as this month's state).
 */
function PastMonthGoal({
  goal,
  online = true,
}: {
  goal: GoalReadModel;
  online?: boolean;
}) {
  return (
    <StripBody>
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Sem meta ainda</EmptyTitle>
          <EmptyDescription>
            <MoneyText inline text={pastGoalSummary(goal)} />
          </EmptyDescription>
        </EmptyHeader>
        {online ? (
          <EmptyContent>
            <LinkButton
              className="w-fit max-md:h-ctl-lg"
              href="/dashboard?meta=nova"
              variant="outline"
            >
              {DEFINE_GOAL_TEXT}
            </LinkButton>
          </EmptyContent>
        ) : null}
      </Empty>
    </StripBody>
  );
}

/** The store's today when the goal settled is of a month already over: the month the card is about now; else null. */
function pastMonthOf(view: GoalView, today: string | null): string | null {
  return view.kind === "settled" && today && endedInPastMonth(view.goal, today)
    ? today
    : null;
}

function SettledOrPast({
  goal,
  pastMonth,
}: {
  goal: GoalReadModel;
  pastMonth: boolean;
}) {
  return pastMonth ? (
    <PastMonthGoal goal={goal} />
  ) : (
    <SettledGoal goal={goal} />
  );
}

const monthGoalTitle = (month: string) => `Meta de ${month.toLowerCase()}`;

function SettledGoal({
  goal,
  online = true,
}: {
  goal: GoalReadModel;
  online?: boolean;
}) {
  const reached = goal.status === "completed";
  return (
    <>
      <div className="grid gap-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
          {goalTitle(goal)}
          <Badge variant={reached ? "ink" : "outline"}>
            {reached ? "Meta atingida" : "Não atingida"}
          </Badge>
        </p>
        <p className={SUPPORT_CLASS}>{goalPeriodShort(goal)}</p>
      </div>
      {goal.achievedValue === null ? null : (
        <p className="text-support">
          <MoneyText
            inline
            text={`Chegou a ${formatGoalValue(goal.kind, goal.achievedValue)} de ${formatGoalValue(goal.kind, goal.target)}.`}
          />
        </p>
      )}
      {online ? (
        <LinkButton
          className="w-fit self-end justify-self-end max-md:h-ctl-lg"
          href="/dashboard?meta=nova"
          size="sm"
          variant="ghost"
        >
          {DEFINE_GOAL_TEXT}
          <ArrowRightIcon aria-hidden="true" data-icon="inline-end" />
        </LinkButton>
      ) : null}
    </>
  );
}

/** The goal while it reads: the shape of the card of a store without a goal (the title and "Definir meta"), its least. */
function GoalSkeleton() {
  return (
    <BlockSkeleton label="Carregando a meta…" titleLine>
      <BlockSentenceSkeleton />
      <BlockActionSkeleton />
    </BlockSkeleton>
  );
}

/**
 * The block with active goals: one goal at a time, the nearest to being reached first (`orderGoalsByProximity`), with
 * the arrows and "1 de 3" in the heading when there is more than one. With one goal the block is as it always was.
 * Every goal sits in the same grid cell, so the tallest sets the height and the swap moves nothing.
 */
function ActiveGoalsBlock({
  controlFocus,
  goals,
  others,
  projection,
  projections,
  today,
  view,
}: {
  controlFocus: RetryFocus | undefined;
  goals: readonly GoalReadModel[];
  others: number;
  projection: GoalProjection | null;
  projections: Readonly<Record<string, GoalProjection | null>> | undefined;
  today: string | null;
  view: Extract<GoalView, { kind: "active" }>;
}) {
  const position = useGoalPosition(goals);
  const carousel = goals.length > 1;
  const projectionOf = (goal: GoalReadModel) =>
    goal.id === view.goal.id ? projection : (projections?.[goal.id] ?? null);
  const helpText = goalHelpText(
    goals.map(projectionOf).find(Boolean) ?? null,
    goals.map((goal) => goalPace(goal, today)).find(Boolean) ?? null
  );
  const renderGoal = (goal: GoalReadModel) => (
    <ActiveGoal
      daysLeft={today ? goalDaysLeftText(goal, today) : null}
      goal={goal}
      projection={projectionOf(goal)}
      today={today}
    />
  );
  return (
    <HomeBlock
      {...(carousel ? { action: <GoalStepper {...position} /> } : {})}
      focus={controlFocus}
      footer={goalFooter(carousel ? goals.length - 1 : others)}
      id="home-goal"
      title="Meta"
      {...(helpText ? { help: { about: "Meta", text: helpText } } : {})}
    >
      {carousel ? (
        <GoalSlides
          position={position}
          slides={goals.map((goal) => ({
            id: goal.id,
            node: renderGoal(goal),
          }))}
        />
      ) : (
        renderGoal(view.goal)
      )}
    </HomeBlock>
  );
}

export function GoalBlock({
  block,
  controlFocus,
  onRetry,
  projection,
  projections,
  retryFocus,
  today,
  view,
}: {
  block: ReadBlock<GoalReadModel[]>;
  /** The focus events of the whole card, so the page can keep the focus when the card is swapped for the one kept on the device. */
  controlFocus?: RetryFocus | undefined;
  onRetry: () => void;
  /** The estimate of the goal that opens, when what it needs is known (`goalProjection`). */
  projection: GoalProjection | null;
  /** The estimate of each goal of the card by its id, by the same rule; without it only the one that opens has one. */
  projections?: Readonly<Record<string, GoalProjection | null>>;
  /** The focus events of the error's "Tentar novamente", so the page can keep the focus when the button leaves. */
  retryFocus?: RetryFocus | undefined;
  /** The store's today by the server's clock, for the days left; null when it is not known (no figures read). */
  today: string | null;
  view: GoalView | null;
}) {
  if (block.status === "hidden") {
    return null;
  }
  if (block.status === "loading") {
    return <GoalSkeleton />;
  }
  if (block.status === "error" || view === null) {
    return (
      <HomeBlock
        focus={controlFocus}
        footer={{ ...GOAL_FOOTER, link: false }}
        id="home-goal"
        panelClassName={ERROR_PANEL_CLASS}
        title="Meta"
      >
        <BlockError
          message="Não foi possível carregar a meta."
          onBlur={retryFocus?.onBlur}
          onFocus={retryFocus?.onFocus}
          onRetry={block.status === "error" && block.retryable ? onRetry : null}
        />
      </HomeBlock>
    );
  }
  if (view.kind === "active") {
    const ordered = orderGoalsByProximity(groupGoals(block.data).active);
    return (
      <ActiveGoalsBlock
        controlFocus={controlFocus}
        goals={ordered.length > 0 ? ordered : [view.goal]}
        others={view.others}
        projection={projection}
        projections={projections}
        today={today}
        view={view}
      />
    );
  }
  const pastMonth = pastMonthOf(view, today);
  const strip = view.kind === "none" || pastMonth !== null;
  return (
    <HomeBlock
      {...(strip
        ? { attributes: STRIP_ATTRIBUTES }
        : { footer: goalFooter(0) })}
      focus={controlFocus}
      id="home-goal"
      title={pastMonth ? monthGoalTitle(monthTitle(pastMonth)) : "Meta"}
    >
      {view.kind === "settled" ? (
        <SettledOrPast goal={view.goal} pastMonth={pastMonth !== null} />
      ) : null}
      {view.kind === "none" ? <NoGoal /> : null}
    </HomeBlock>
  );
}

/**
 * The goal without a connection (§ 7.3, § 7.4): the one the card showed, kept on the device, by the rule of the
 * period; with no copy, "Sem conexão", on the height of the card with "Definir meta" (the one a store without a goal
 * has with the connection), so the blocks under it stay. Setting or seeing the other goals needs the connection: no link.
 */
export function OfflineGoalBlock({ goal }: { goal: OfflineGoal }) {
  let content: React.ReactNode;
  let title = "Meta";
  let strip = true;
  switch (goal.kind) {
    case "active":
      strip = false;
      content = goal.ended ? (
        <EndedGoal goal={goal.goal} />
      ) : (
        <ActiveGoal goal={goal.goal} />
      );
      break;
    case "settled":
      if (goal.currentMonth) {
        title = monthGoalTitle(goal.currentMonth);
        content = <PastMonthGoal goal={goal.goal} online={false} />;
      } else {
        strip = false;
        content = <SettledGoal goal={goal.goal} online={false} />;
      }
      break;
    default:
      content = (
        <StripBody>
          <p className="flex min-h-ctl-md items-center text-muted-foreground">
            Sem conexão
          </p>
        </StripBody>
      );
  }
  return (
    <HomeBlock
      {...(strip
        ? { attributes: STRIP_ATTRIBUTES }
        : { footer: { ...GOAL_FOOTER, link: false } })}
      id="home-goal"
      title={title}
    >
      {content}
    </HomeBlock>
  );
}
