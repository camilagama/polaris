import {
  type BillingPlanView,
  billingStartCheckoutInput,
} from "@polaris/contracts";
import { REFUND_WINDOW_DAYS } from "@polaris/domain/billing/plan-view";
import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Badge } from "@/ui/badge";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { Input } from "@/ui/input";
import { InsetBlock } from "@/ui/inset-block";
import { RadioGroup, RadioGroupItem } from "@/ui/radio-group";
import { Money } from "@/ui/money";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useHoldSwap } from "../lib/unsent-work";
import {
  type CycleMonths,
  defaultCycle,
  METHOD_HINTS,
  METHOD_NAMES,
  offerCycles,
  offerMethods,
  offerTerms,
  type PlanMethod,
  PRO_PITCH,
  type Refusal,
  taxIdDigits,
} from "./subscription-model";
import { OFFER_TITLE_ID, WRAPS_XL } from "./subscription-parts";

/** What the offer asks the server to start: the payer only for Pix Automático (the card sends nothing of it). */
export type CheckoutRequest =
  | { cycleMonths: CycleMonths; method: "card"; trial: boolean }
  | {
      cycleMonths: CycleMonths;
      method: "pix_automatic";
      payer: { email: string; name: string; taxId: string };
      trial: boolean;
    };

type PayerField = "email" | "name" | "taxId";

const PAYER_FIELD_ERRORS: Readonly<Record<PayerField, string>> = {
  email: "Informe um e-mail válido.",
  name: "Informe o nome de quem paga, como no banco.",
  taxId: "Informe um CPF ou CNPJ válido.",
};

/** The fields the contract refuses, checked before the trip with the same schema the server reads. */
function payerProblems(
  organizationId: string,
  request: Extract<CheckoutRequest, { method: "pix_automatic" }>
): PayerField[] {
  const parsed = billingStartCheckoutInput.safeParse({
    ...request,
    organizationId,
  });
  if (parsed.success) {
    return [];
  }
  const fields = new Set<PayerField>();
  for (const issue of parsed.error.issues) {
    const [first, second] = issue.path;
    if (
      first === "payer" &&
      (second === "email" || second === "name" || second === "taxId")
    ) {
      fields.add(second);
    }
  }
  return [...fields];
}

/** The payer's fields in the order of the screen. */
const PAYER_ORDER: readonly PayerField[] = ["name", "taxId", "email"];

/** The ids of the payer's inputs: the first one refused takes the focus. */
const PAYER_ID = "subscription-payer";

interface PayerDraft {
  email: string;
  name: string;
  taxId: string;
}

function PayerFields({
  disabled,
  draft,
  onChange,
  problems,
}: {
  disabled: boolean;
  draft: PayerDraft;
  onChange: (next: PayerDraft) => void;
  problems: readonly PayerField[];
}) {
  const id = PAYER_ID;
  const field = (name: PayerField) => ({
    "aria-describedby": `${id}-${name}-error ${id}-${name}-hint`,
    "aria-invalid": problems.includes(name) || undefined,
    disabled,
    id: `${id}-${name}`,
    onChange: (event: ChangeEvent<HTMLInputElement>) =>
      onChange({ ...draft, [name]: event.target.value }),
    value: draft[name],
  });
  const error = (name: PayerField) => (
    <FieldError id={`${id}-${name}-error`}>
      {problems.includes(name) ? PAYER_FIELD_ERRORS[name] : null}
    </FieldError>
  );
  return (
    <FieldSet>
      <FieldLegend className="mb-4" variant="label">
        Quem paga
      </FieldLegend>
      <Field data-invalid={problems.includes("name") || undefined}>
        <FieldLabel htmlFor={`${id}-name`}>Nome</FieldLabel>
        <Input autoComplete="name" {...field("name")} />
        {error("name")}
        <FieldDescription id={`${id}-name-hint`}>
          Como aparece no banco.
        </FieldDescription>
      </Field>
      <Field data-invalid={problems.includes("taxId") || undefined}>
        <FieldLabel htmlFor={`${id}-taxId`}>CPF ou CNPJ</FieldLabel>
        <Input
          autoComplete="off"
          className="max-w-[14rem]"
          inputMode="numeric"
          selectOnFocus={false}
          {...field("taxId")}
        />
        {error("taxId")}
        <FieldDescription id={`${id}-taxId-hint`}>
          O banco pede o documento de quem autoriza o Pix Automático. O Polaris
          não guarda o número do documento.
        </FieldDescription>
      </Field>
      <Field data-invalid={problems.includes("email") || undefined}>
        <FieldLabel htmlFor={`${id}-email`}>E-mail</FieldLabel>
        <Input
          autoComplete="email"
          inputMode="email"
          type="email"
          {...field("email")}
        />
        {error("email")}
        <FieldDescription id={`${id}-email-hint`}>
          Para os avisos da cobrança.
        </FieldDescription>
      </Field>
      <p className={cn("m-0", SUPPORT_CLASS)}>
        Esses dados vão para o serviço de pagamento do Pix só para criar a
        cobrança.
      </p>
    </FieldSet>
  );
}

interface ChoiceProps<T extends number | string> {
  disabled: boolean;
  label: string;
  onChange: (value: T) => void;
  options: readonly {
    badge?: string | null;
    detail: ReactNode;
    title: string;
    value: T;
  }[];
  value: T | null;
}

const UNIT_SEPARATOR = " · ";

/**
 * "por ano · R$ 20,75 por mês": the part after the separator is one atomic piece, so on a narrow card the line wraps
 * before "R$ 20,75 por mês" and not between the amount and "por mês", which would leave those two words alone on the
 * last line (in Chromium `text-pretty` alone leaves them there). `inline-block max-w-full` keeps it whole while it
 * fits and lets it wrap inside, instead of spilling out of the card, when the text is enlarged past the card's width.
 * The "·" is not in the flow: it hangs to the left of that piece, in a gap the piece before it reserves with its
 * margin, so when the piece starts a new line the dot lands outside the card's text box and `overflow-x-clip` (on
 * `CycleDetail`) drops it, and no line starts or ends with it. The text is the same.
 */
function CycleUnit({ unit }: { unit: string }) {
  const at = unit.indexOf(UNIT_SEPARATOR);
  if (at < 0) {
    return <MoneyText inline text={unit} />;
  }
  return (
    <>
      <span className="mr-[0.6em]">
        <MoneyText inline text={unit.slice(0, at)} />
      </span>{" "}
      <span className="relative inline-flex max-w-full">
        <span className="absolute right-full mr-[0.25em]">
          {UNIT_SEPARATOR.trimStart()}
        </span>
        <span className="inline-block max-w-full">
          <MoneyText inline text={unit.slice(at + UNIT_SEPARATOR.length)} />
        </span>
      </span>
    </>
  );
}

function CycleDetail({ price, unit }: { price: string; unit: string }) {
  return (
    <span className="block overflow-x-clip">
      <Money className="font-semibold text-foreground" size="lg" text={price} />{" "}
      <CycleUnit unit={unit} />
    </span>
  );
}

/**
 * Radio cards (the choice is the field) under a visible legend that names the group: Base UI radios are spans, so
 * `disabled` goes on each, not on the fieldset.
 */
function Choice<T extends number | string>({
  disabled,
  label,
  onChange,
  options,
  value,
}: ChoiceProps<T>) {
  const id = useId();
  const legendId = `${id}-legend`;
  const handleValue = useCallback(
    (next: unknown) => onChange(next as T),
    [onChange]
  );
  return (
    <FieldSet>
      <FieldLegend id={legendId} variant="label">
        {label}
      </FieldLegend>
      <RadioGroup
        aria-labelledby={legendId}
        className="grid-cols-1 sm:grid-cols-2"
        disabled={disabled}
        onValueChange={handleValue}
        value={value}
      >
        {options.map((option) => (
          <FieldLabel htmlFor={`${id}-${option.value}`} key={option.value}>
            <Field orientation="horizontal">
              <FieldContent className="min-w-0">
                <FieldTitle className="flex-wrap">
                  {option.title}
                  {option.badge ? (
                    <Badge variant="secondary">{option.badge}</Badge>
                  ) : null}
                </FieldTitle>
                <FieldDescription>{option.detail}</FieldDescription>
              </FieldContent>
              <RadioGroupItem
                disabled={disabled}
                id={`${id}-${option.value}`}
                value={option.value}
              />
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
    </FieldSet>
  );
}

/** The button while it waits: the card opens a page, Pix Automático makes its code here. */
function pendingLabel(
  pending: boolean,
  method: PlanMethod | null,
  action: string
): string {
  if (!pending) {
    return action;
  }
  return method === "pix_automatic" ? "Gerando o código…" : "Abrindo…";
}

/**
 * The offer of the Pro (AS-11 to AS-13): the cycles of the catalog with the monthly one chosen, the methods the
 * server offers, the payer of Pix Automático, the first charge and its price before any page or code, and one
 * button that stays off while it waits (AS-18).
 */
export function OfferCard({
  now,
  online,
  onStart,
  organizationId,
  payerDefaults,
  pending,
  plan,
  refusal,
  onEdit,
  onReread,
}: {
  now: Date;
  online: boolean;
  /** The person changed a choice or a field: the last refusal is old news (U-56). */
  onEdit: () => void;
  onReread: () => void;
  onStart: (request: CheckoutRequest) => void;
  organizationId: string;
  payerDefaults: { email: string; name: string };
  pending: boolean;
  plan: BillingPlanView;
  refusal: Refusal | null;
}) {
  const cycles = useMemo(() => offerCycles(plan), [plan]);
  const methods = useMemo(() => offerMethods(plan), [plan]);
  const [chosenCycle, setCycle] = useState<CycleMonths | null>(() =>
    defaultCycle(cycles)
  );
  const [chosenMethod, setMethod] = useState<PlanMethod | null>(
    () => methods[0] ?? null
  );
  // a plan read again may not offer the choice any more: the default of what it offers stands in for it
  const cycle = cycles.some((item) => item.cycleMonths === chosenCycle)
    ? chosenCycle
    : defaultCycle(cycles);
  const method =
    chosenMethod !== null && methods.includes(chosenMethod)
      ? chosenMethod
      : (methods[0] ?? null);
  const [payer, setPayer] = useState<PayerDraft>(() => ({
    email: payerDefaults.email,
    name: payerDefaults.name,
    taxId: "",
  }));
  const [problems, setProblems] = useState<PayerField[]>([]);
  // the session's name and e-mail arrive after the first render: they fill only what the person did not type
  const [filledFrom, setFilledFrom] = useState(payerDefaults);
  if (
    filledFrom.email !== payerDefaults.email ||
    filledFrom.name !== payerDefaults.name
  ) {
    setFilledFrom(payerDefaults);
    setPayer((current) => ({
      ...current,
      email: current.email || payerDefaults.email,
      name: current.name || payerDefaults.name,
    }));
  }
  useHoldSwap(
    payer.taxId !== "" ||
      payer.name !== payerDefaults.name ||
      payer.email !== payerDefaults.email
  );
  const chosen = cycles.find((item) => item.cycleMonths === cycle) ?? null;
  // the header gives the ring and the tabindex only to a title with a ref; the focus itself comes by id (focusHeading)
  const titleRef = useRef<HTMLHeadingElement>(null);
  const refusalRef = useRef<HTMLDivElement>(null);
  // each refusal is a new object, so a repeated text moves the focus again; the effect runs after the controls
  // were enabled again, and the alert is not the submit button, so an Enter cannot start a second checkout
  useEffect(() => {
    if (refusal !== null) {
      refusalRef.current?.focus();
    }
  }, [refusal]);

  const handleCycle = useCallback(
    (next: CycleMonths) => {
      setCycle(next);
      onEdit();
    },
    [onEdit]
  );
  const handleMethod = useCallback(
    (next: PlanMethod) => {
      setMethod(next);
      setProblems([]);
      onEdit();
    },
    [onEdit]
  );

  const handlePayer = useCallback(
    (next: PayerDraft) => {
      setPayer(next);
      setProblems([]);
      onEdit();
    },
    [onEdit]
  );

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (pending || !online || cycle === null || method === null) {
        return;
      }
      const trial = plan.trialAvailable;
      if (method === "card") {
        onStart({ cycleMonths: cycle, method, trial });
        return;
      }
      const request = {
        cycleMonths: cycle,
        method,
        payer: {
          email: payer.email.trim(),
          name: payer.name.trim(),
          taxId: taxIdDigits(payer.taxId),
        },
        trial,
      } as const;
      const found = payerProblems(organizationId, request);
      setProblems(found);
      if (found.length > 0) {
        // the first field on the screen, in its order
        const first = PAYER_ORDER.find((field) => found.includes(field));
        document.getElementById(`${PAYER_ID}-${first}`)?.focus();
        return;
      }
      onStart(request);
    },
    [cycle, method, onStart, online, organizationId, payer, pending, plan]
  );

  if (cycles.length === 0 || methods.length === 0 || chosen === null) {
    return (
      <Alert>
        <AlertDescription>
          A assinatura do Pro não está disponível agora. Nada muda no seu plano.
        </AlertDescription>
      </Alert>
    );
  }
  const terms = offerTerms({
    amount: chosen.amount,
    method: method ?? "card",
    now,
    trialAvailable: plan.trialAvailable,
  });
  return (
    <Block aria-labelledby="subscription-offer-title">
      {/* "Ver o Pro" scrolls to this title: without the margin the header of the app covers the top of its ring */}
      <BlockHeader
        className="[&_h2]:scroll-mt-4"
        id={OFFER_TITLE_ID}
        title="Plano Pro"
        titleRef={titleRef}
      />
      <BlockPanel>
        <p className={cn("m-0", SUPPORT_CLASS)}>{PRO_PITCH}</p>
        <form
          className="grid gap-4 border-t pt-(--card-spacing)"
          noValidate
          onSubmit={handleSubmit}
        >
          <div className="grid gap-6">
            <Choice
              disabled={pending}
              label="Cobrança"
              onChange={handleCycle}
              options={cycles.map((item) => ({
                badge: item.bonus,
                detail: <CycleDetail price={item.price} unit={item.unit} />,
                title: item.name,
                value: item.cycleMonths,
              }))}
              value={cycle}
            />
            <Choice
              disabled={pending}
              label="Como pagar"
              onChange={handleMethod}
              options={methods.map((item) => ({
                detail: METHOD_HINTS[item],
                title: METHOD_NAMES[item],
                value: item,
              }))}
              value={method}
            />
          </div>
          {method === "pix_automatic" ? (
            <PayerFields
              disabled={pending}
              draft={payer}
              onChange={handlePayer}
              problems={problems}
            />
          ) : null}
          <InsetBlock
            className="grid gap-1 p-3"
            data-testid="subscription-terms"
          >
            <p className="m-0 text-pretty">
              <strong className="font-semibold">{terms.lead}</strong>{" "}
              <MoneyText inline text={terms.charge} />
            </p>
            {/* the Pix trial text has no number of days (AC-12): the rule of the refund stays in the footer */}
            {plan.trialAvailable && method !== "pix_automatic" ? (
              <p className={cn("m-0", SUPPORT_CLASS)}>
                Depois da primeira cobrança você ainda pode desistir em até{" "}
                {REFUND_WINDOW_DAYS} dias e receber o valor de volta.
              </p>
            ) : null}
          </InsetBlock>
          {refusal ? (
            <ResultAlert
              ref={refusalRef}
              stacked={
                refusal.reread ? (
                  <Button
                    onClick={onReread}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    Atualizar
                  </Button>
                ) : undefined
              }
              tone="error"
            >
              {refusal.text}
            </ResultAlert>
          ) : null}
          <div>
            <Button
              {...connectionControlProps(online)}
              aria-busy={pending || undefined}
              className={cn(WRAPS_XL, "max-md:w-full")}
              disabled={pending}
              size="xl"
              type="submit"
            >
              {pendingLabel(pending, method, terms.action)}
            </Button>
          </div>
        </form>
      </BlockPanel>
    </Block>
  );
}
