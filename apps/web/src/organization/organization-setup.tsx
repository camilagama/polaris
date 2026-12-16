import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Field, FieldError, FieldLabel } from "@/ui/field";
import { Input } from "@/ui/input";
import { documentTitle } from "../app-shell/navigation-model";
import { orpcClient } from "../lib/orpc";
import { useHoldSwap } from "../lib/unsent-work";
import { SignedInAs } from "../offline/runtime/logout-control";
import { SelectField } from "../sales/sale-fields";
import { EntryAlert, EntryScreen, SubmitButton } from "../sign-in/entry-ui";
import {
  BRAZIL_TIMEZONES,
  initialTimezone,
  MAX_ORGANIZATION_NAME_LENGTH,
  SETUP_SESSION_ENDED,
  type SetupErrors,
  setupErrorMessage,
  validateSetup,
} from "./organization-setup-model";

const TITLE = "Abra a sua loja";

interface OrganizationSetupProps {
  /** Called once the organization exists (created or already there). */
  onOpened: () => void;
}

/**
 * First access: the signed-in user has no organization yet. Opening is
 * idempotent: an existing organization is opened without changing its data.
 * It stands alone, with no menu (there is nothing to go to yet) and "Entrou como … Sair" in the card, so a person
 * who signed in with the wrong account can see it and leave.
 */
export function OrganizationSetup({ onOpened }: OrganizationSetupProps) {
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(initialTimezone);
  const [errors, setErrors] = useState<SetupErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useHoldSwap(name.trim() !== "");
  const nameRef = useRef<HTMLInputElement>(null);

  // the tab says what the page is, and gives the title back when the organization opens
  useEffect(() => {
    const previous = document.title;
    document.title = documentTitle(TITLE);
    return () => {
      document.title = previous;
    };
  }, []);

  const handleNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setName(event.target.value);
      setErrors(({ name: _cleared, ...rest }) => rest);
    },
    []
  );
  const handleTimezoneChange = useCallback((value: string) => {
    setTimezone(value);
    setErrors(({ timezone: _cleared, ...rest }) => rest);
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (pending) {
        return;
      }
      const { errors: found, input } = validateSetup({ name, timezone });
      setErrors(found);
      setFailure(null);
      if (input === null) {
        nameRef.current?.focus();
        return;
      }
      setPending(true);
      try {
        await orpcClient.organization.createInitial(input);
        onOpened();
      } catch (error) {
        setFailure(setupErrorMessage(error));
        setPending(false);
      }
    },
    [name, onOpened, pending, timezone]
  );
  const handleSubmitEvent = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      handleSubmit(event).catch(() => undefined);
    },
    [handleSubmit]
  );

  return (
    <EntryScreen
      halves={false}
      help
      support="Dê um nome à sua loja. Dá para mudar depois."
      title={TITLE}
    >
      <form
        aria-label={TITLE}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={handleSubmitEvent}
      >
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="organization-name">Nome da loja</FieldLabel>
          <Input
            aria-describedby={
              errors.name ? "organization-name-error" : undefined
            }
            aria-invalid={errors.name ? true : undefined}
            autoComplete="organization"
            id="organization-name"
            maxLength={MAX_ORGANIZATION_NAME_LENGTH}
            onChange={handleNameChange}
            placeholder="Ex.: Loja Horizonte"
            ref={nameRef}
            required
            value={name}
          />
          <FieldError id="organization-name-error">{errors.name}</FieldError>
        </Field>
        <SelectField
          error={errors.timezone}
          hint="É o horário que o Polaris usa nas datas das vendas."
          id="organization-timezone"
          label="Horário da loja"
          onChange={handleTimezoneChange}
          options={BRAZIL_TIMEZONES}
          placeholder="Escolha o horário"
          value={timezone}
        />
        {failure ? (
          <EntryAlert focus={failure !== SETUP_SESSION_ENDED} key={failure}>
            {failure}
          </EntryAlert>
        ) : null}
        <SubmitButton pending={pending} pendingText="Abrindo…">
          Abrir loja
        </SubmitButton>
      </form>
      <SignedInAs endsWithoutRuntime />
    </EntryScreen>
  );
}
