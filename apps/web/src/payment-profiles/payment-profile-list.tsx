import type {
  PaymentFeeConfigurationReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import BanknoteIcon from "lucide-react/dist/esm/icons/banknote";
import CircleEllipsisIcon from "lucide-react/dist/esm/icons/circle-ellipsis";
import CreditCardIcon from "lucide-react/dist/esm/icons/credit-card";
import LandmarkIcon from "lucide-react/dist/esm/icons/landmark";
import QrCodeIcon from "lucide-react/dist/esm/icons/qr-code";
import WalletIcon from "lucide-react/dist/esm/icons/wallet";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  useCallback,
  useId,
} from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { BlockHeader } from "@/ui/block-header";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { Field, FieldLabel } from "@/ui/field";
import { Figure } from "@/ui/figure";
import { MoneyText } from "@/ui/hidden-values";
import { LabeledValue } from "@/ui/labeled-value";
import { ListBlock } from "@/ui/list-block";
import { ListNoResult } from "@/ui/list-notice";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { RowMenu } from "@/ui/row-menu";
import { ProfileRowSkeleton } from "@/ui/skeleton";
import { StatusLine } from "@/ui/status-line";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { countText } from "../lib/count-text";
import { PAYMENT_METHOD_NAMES } from "../lib/payment-method-names";
import {
  describeFee,
  FEE_PARTS_SEPARATOR,
  settlementText,
} from "./payment-fee-model";

/* The list of the profiles on the `ListBlock` (ADR 0103): one row per profile, and in each row a block per rule. A fee
   that is not known is never shown as zero: italic, underlined with a dashed line and in the warning color. */

const LIST_TITLE = "Formas de receber cadastradas";
/** The (i) sits beside the title of the list in every state, framed or not. */
const LIST_HELP = {
  about: "Formas de receber",
  text: "Organize métodos, parcelamento, prazo de recebimento e taxas por forma de receber.",
};
/** The list was not read (no connection): it is not an empty list (U-60). */
const PROFILES_NOT_LOADED =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";

function FeeFigure({
  fee,
  label,
}: {
  fee: PaymentFeeConfigurationReadModel;
  label: string;
}) {
  const { fixed, percentage, text, unknown } = describeFee(fee);
  const figured = fixed !== null || percentage !== null;
  return (
    <LabeledValue className="text-pretty" label={label}>
      <span
        className={cn(
          unknown &&
            "border-warning/50 border-b border-dashed text-warning italic"
        )}
      >
        {figured ? (
          <>
            {fixed === null ? null : <MoneyText text={fixed} />}
            {fixed !== null && percentage !== null ? FEE_PARTS_SEPARATOR : null}
            {percentage === null ? null : <Figure>{percentage}</Figure>}
          </>
        ) : (
          text
        )}
      </span>
    </LabeledValue>
  );
}

/** The term in days: the number is a `Figure` and the word, which `settlementText` chooses, stays in Geist. */
function Settlement({ days }: { days: number | null }) {
  if (days === null) {
    return settlementText(days);
  }
  const [amount = "", ...unit] = settlementText(days).split(" ");
  return (
    <>
      <Figure>{amount}</Figure> {unit.join(" ")}
    </>
  );
}

/** The parts of a rule's title: each stays whole on its line and the dot opens the next one, so a line never ends on a dot. */
function ruleTitleParts(
  rule: PaymentProfileReadModel["rules"][number]
): string[] {
  const method =
    PAYMENT_METHOD_NAMES.find(([id]) => id === rule.method)?.[1] ?? "";
  if (rule.method !== "credit_card") {
    return [method];
  }
  const plan =
    rule.installmentPlan === "issuer" ? "emissor" : "estabelecimento";
  return [method, `· ${rule.installments}x`, `· ${plan}`];
}

function RuleTitle({
  rule,
}: {
  rule: PaymentProfileReadModel["rules"][number];
}) {
  const parts = ruleTitleParts(rule);
  return (
    <p className={NAME_CLASS}>
      {parts.map((part, index) => (
        <Fragment key={part}>
          {index === 0 ? null : " "}
          <span className="whitespace-nowrap">{part}</span>
        </Fragment>
      ))}
    </p>
  );
}

const METHOD_ICON: Readonly<
  Record<PaymentProfileReadModel["rules"][number]["method"], typeof WalletIcon>
> = {
  bank_transfer: LandmarkIcon,
  cash: BanknoteIcon,
  credit_card: CreditCardIcon,
  debit_card: CreditCardIcon,
  other: CircleEllipsisIcon,
  pix: QrCodeIcon,
};

/** One method on every rule draws that method; several (or none yet) draw the wallet that holds them all. */
function ProfileIcon({ profile }: { profile: PaymentProfileReadModel }) {
  const used = new Set(profile.rules.map((rule) => rule.method));
  const [only] = used;
  const Icon = used.size === 1 && only ? METHOD_ICON[only] : WalletIcon;
  return <Icon />;
}

interface ProfileRowProps {
  onChangeLifecycle: (profile: PaymentProfileReadModel) => void;
  onEdit: (profile: PaymentProfileReadModel) => void;
  /** Offline the lifecycle action says why and sends nothing. */
  online: boolean;
  pending: boolean;
  profile: PaymentProfileReadModel;
}

/**
 * The actions of an active profile (two: edit and archive) are the "…" menu, archive last and apart as the destructive
 * item. The trigger carries `data-profile-edit`: it is where the focus returns when the form that "Editar" opened
 * closes. Offline "Arquivar" stays open on click so the reason it points at is still read beside it.
 */
function ProfileMenu({
  onChangeLifecycle,
  onEdit,
  online,
  pending,
  profile,
}: ProfileRowProps) {
  const handleEdit = useCallback(() => onEdit(profile), [onEdit, profile]);
  const handleLifecycle = useCallback(
    () => onChangeLifecycle(profile),
    [onChangeLifecycle, profile]
  );
  return (
    <RowMenu
      disabled={pending}
      label={`Mais ações para ${profile.name}`}
      triggerProps={{ "data-profile-edit": "" }}
    >
      <DropdownMenuItem
        aria-label={`Editar forma de receber ${profile.name}`}
        onClick={handleEdit}
      >
        Editar
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        {...connectionControlProps(online)}
        aria-label={`Arquivar forma de receber ${profile.name}`}
        closeOnClick={online}
        onClick={handleLifecycle}
        variant="destructive"
      >
        Arquivar
      </DropdownMenuItem>
    </RowMenu>
  );
}

/** An archived profile has one action, restore: a button on the row, not a menu. */
function RestoreButton({
  onChangeLifecycle,
  online,
  pending,
  profile,
}: ProfileRowProps) {
  const handleLifecycle = useCallback(
    () => onChangeLifecycle(profile),
    [onChangeLifecycle, profile]
  );
  return (
    <Button
      {...connectionControlProps(online)}
      aria-label={`Restaurar forma de receber ${profile.name}`}
      disabled={pending}
      onClick={handleLifecycle}
      size="sm"
      type="button"
      variant="outline"
    >
      Restaurar
    </Button>
  );
}

function ProfileRow(props: ProfileRowProps) {
  const { profile } = props;
  const active = profile.status === "active";
  const count = countText(profile.rules.length, "regra", "regras");
  return (
    <ListBlock.Row
      className="flex-wrap items-start"
      data-profile-id={profile.id}
      tile={<ProfileIcon profile={profile} />}
    >
      <div
        className={cn(
          "flex min-w-0 flex-1 items-start justify-between gap-x-3 gap-y-2",
          !active && "flex-col min-[40rem]:flex-row"
        )}
      >
        <div className="grid min-w-0 gap-0.5 min-[40rem]:grid-cols-[minmax(0,auto)_max-content] min-[40rem]:gap-x-3">
          <p
            className={cn(
              NAME_CLASS,
              "min-[40rem]:col-start-1 min-[40rem]:row-start-1"
            )}
          >
            {profile.name}
          </p>
          <p
            className={cn(
              SUPPORT_CLASS,
              "min-[40rem]:col-span-2 min-[40rem]:row-start-2"
            )}
          >
            {count}
          </p>
          <Badge
            className="mt-0.5 justify-self-start min-[40rem]:col-start-2 min-[40rem]:row-start-1 min-[40rem]:mt-0 min-[40rem]:self-center"
            variant={active ? "outline" : "secondary"}
          >
            {active ? "Ativo" : "Arquivado"}
          </Badge>
        </div>
        <div className="flex shrink-0 justify-end">
          {active ? <ProfileMenu {...props} /> : <RestoreButton {...props} />}
        </div>
      </div>
      {profile.rules.length === 0 ? null : (
        <ul className="grid basis-full divide-y divide-border border-t min-[40rem]:ml-12">
          {profile.rules.map((rule) => (
            <li className="grid min-w-0 gap-2 py-3 last:pb-0" key={rule.id}>
              <RuleTitle rule={rule} />
              <dl className="grid gap-x-3 gap-y-2 text-support min-[30rem]:grid-cols-3">
                <LabeledValue label="Recebimento">
                  <Settlement days={rule.expectedSettlementDays} />
                </LabeledValue>
                <FeeFigure fee={rule.processingFee} label="Processamento" />
                <FeeFigure fee={rule.anticipationFee} label="Antecipação" />
              </dl>
            </li>
          ))}
        </ul>
      )}
    </ListBlock.Row>
  );
}

interface ListBodyProps
  extends Omit<ProfileRowProps, "profile">,
    Pick<ComponentProps<typeof ReadErrorNotice>, "onBlur" | "onFocus"> {
  /** Some profile exists, archived or not: an empty list then means the filter, not an empty organization. */
  hasAnyProfile: boolean;
  loadError: string | null;
  loading: boolean;
  /** The list could not be read for lack of a connection: never shown as "no profile". */
  notLoaded: boolean;
  onRetry: () => void;
  profiles: PaymentProfileReadModel[];
}

/** The states with no frame (not read, read error, no profile at all) have no panel to hold the (i): the heading row of the block draws the title and the (i) beside it, as the framed states do. */
function UnframedState({ children }: { children: ReactNode }) {
  const headingId = useId();
  return (
    <div className="grid gap-4">
      <BlockHeader help={LIST_HELP} id={headingId} title={LIST_TITLE} />
      {children}
    </div>
  );
}

function ListBody({
  loadError,
  loading,
  notLoaded,
  onBlur,
  onChangeLifecycle,
  onEdit,
  onFocus,
  hasAnyProfile,
  online,
  onRetry,
  pending,
  profiles,
}: ListBodyProps) {
  if (loading) {
    return (
      <ListBlock
        help={LIST_HELP}
        skeleton={<ProfileRowSkeleton />}
        state="loading"
        title={LIST_TITLE}
      />
    );
  }
  if (notLoaded) {
    return (
      <UnframedState>
        <StatusLine>{PROFILES_NOT_LOADED}</StatusLine>
      </UnframedState>
    );
  }
  if (loadError) {
    // a list that could not be read is not an empty list: it says so, and offers to read again
    return (
      <UnframedState>
        <ReadErrorNotice
          message={loadError}
          onBlur={onBlur}
          onFocus={onFocus}
          onRetry={onRetry}
        />
      </UnframedState>
    );
  }
  if (profiles.length === 0 && !hasAnyProfile) {
    return (
      <UnframedState>
        <EmptyState
          afterRead
          icon={CreditCardIcon}
          support="Adicione uma forma de receber para registrar métodos e taxas."
          title="Nenhuma forma de receber cadastrada."
        />
      </UnframedState>
    );
  }
  if (profiles.length === 0) {
    return (
      <ListBlock
        emptyNotice={
          <>
            <ListNoResult>Nenhuma forma de receber ativa.</ListNoResult>
            <p className={SUPPORT_CLASS}>
              As formas de receber arquivadas aparecem com “Incluir arquivados”.
            </p>
          </>
        }
        help={LIST_HELP}
        state="filtered-empty"
        title={LIST_TITLE}
      />
    );
  }
  return (
    <ListBlock help={LIST_HELP} state="rows" title={LIST_TITLE}>
      {profiles.map((profile) => (
        <ProfileRow
          key={profile.id}
          onChangeLifecycle={onChangeLifecycle}
          onEdit={onEdit}
          online={online}
          pending={pending}
          profile={profile}
        />
      ))}
    </ListBlock>
  );
}

interface PaymentProfileListProps extends ListBodyProps {
  /** The "Nova forma de receber" button from 760 px, at the end of the line of the filter (the phone keeps it under the title). */
  action?: ReactNode;
  includeArchived: boolean;
  onIncludeArchivedChange: (checked: boolean) => void;
}

/** The profiles of the organization, with the choice of showing the archived ones above the frame. */
export function PaymentProfileList({
  action,
  includeArchived,
  onIncludeArchivedChange,
  ...body
}: PaymentProfileListProps) {
  return (
    <div className="grid gap-4">
      <div
        className="flex items-center justify-between gap-3"
        data-archived-row=""
      >
        <Field className="min-h-ctl-md w-auto" orientation="horizontal">
          <Checkbox
            checked={includeArchived}
            id="payment-archived"
            onCheckedChange={onIncludeArchivedChange}
          />
          <FieldLabel htmlFor="payment-archived">Incluir arquivados</FieldLabel>
        </Field>
        {action}
      </div>
      <ListBody {...body} />
    </div>
  );
}
