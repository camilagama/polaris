import MonitorIcon from "lucide-react/dist/esm/icons/monitor";
import MonitorSmartphoneIcon from "lucide-react/dist/esm/icons/monitor-smartphone";
import SmartphoneIcon from "lucide-react/dist/esm/icons/smartphone";
import TabletIcon from "lucide-react/dist/esm/icons/tablet";
import { useCallback, useRef } from "react";
import { focusIsLost } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button, WRAPPING_LABEL_CLASS } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { FactLine } from "@/ui/fact-line";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/ui/field";
import { ListBlock } from "@/ui/list-block";
import { ResultAlert } from "@/ui/result-notice";
import { ROW_BODY_CLASS, ROW_TEXT_CLASS } from "../../catalog/screen-parts";
import {
  confirmLabel,
  KEEP_DEVICE_LABEL,
  type DeviceKind,
  type DeviceRow,
  END_OTHER_SESSIONS_HELP,
  END_OTHER_SESSIONS_LABEL,
  END_OTHER_SESSIONS_WARNING,
  REVOKE_TITLE,
  REVOKE_WARNING,
  REVOKE_WARNING_NOTE,
  REVOKING_LABEL,
} from "./devices-model";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";

/** Where the focus goes when the confirmation closes without a cancel: the heading of the screen. */
export const DEVICES_HEADING_ID = "devices-title";

const CONFIRMATION_SELECTOR = '[data-slot="dialog-content"]';

interface RowProps {
  /** What went wrong with the last attempt, said inside the confirmation, right above the buttons. */
  actionError: string | null;
  busy: boolean;
  confirming: boolean;
  endOtherSessions: boolean;
  offline: boolean;
  onAsk: (id: string) => void;
  onCancel: () => void;
  onChoose: (endOtherSessions: boolean) => void;
  /** There is a connection: Sair can revoke this device on the server before it leaves. */
  online: boolean;
  onRevoke: (id: string) => void;
  /** The line of the screen that says why the button is off (offline, or this browser's device not known yet). */
  reasonId?: string | undefined;
  row: DeviceRow;
  /** The session is over (the panel above says so): no promise about what Sair does. */
  sessionGone: boolean;
}

const THIS_DEVICE_ONLINE_HELP = (
  <>
    Para tirar este aparelho, use <strong>Sair</strong>, no menu da loja, no
    alto da tela.
  </>
);
const THIS_DEVICE_OFFLINE_HELP =
  "Sair sem conexão não tira este aparelho da lista. Ele sai quando você sair conectado, ou pode ser revogado de outro aparelho.";

interface RevokeFormProps {
  actionError: string | null;
  busy: boolean;
  endOtherSessions: boolean;
  offline: boolean;
  onCancel: () => void;
  onChoose: (endOtherSessions: boolean) => void;
  onRevoke: () => void;
  /** The line of the screen that says why the confirm is off; it is read from the page even behind the dialog. */
  reasonId?: string | undefined;
  row: DeviceRow;
}

/**
 * The rest of the confirmation of a revocation, in the order of the rule: the extra choice (always
 * unticked on opening), the error of the attempt right above the buttons, then the buttons.
 */
export function RevokeForm({
  actionError,
  busy,
  endOtherSessions,
  offline,
  onCancel,
  onChoose,
  onRevoke,
  reasonId,
  row,
}: RevokeFormProps) {
  const blocked = busy || offline;
  const helpId = `${row.id}-help`;
  return (
    <>
      <Field orientation="horizontal">
        <Checkbox
          aria-describedby={helpId}
          checked={endOtherSessions}
          disabled={blocked}
          id={`${row.id}-end-others`}
          onCheckedChange={onChoose}
        />
        <FieldContent>
          <FieldLabel htmlFor={`${row.id}-end-others`}>
            {END_OTHER_SESSIONS_LABEL}
          </FieldLabel>
          <FieldDescription id={helpId}>
            {END_OTHER_SESSIONS_HELP}
          </FieldDescription>
        </FieldContent>
      </Field>
      {endOtherSessions ? (
        <p className="font-medium">{END_OTHER_SESSIONS_WARNING}</p>
      ) : null}
      {actionError ? (
        <ResultAlert tone="error">{actionError}</ResultAlert>
      ) : null}
      <DialogFooter>
        <Button
          aria-disabled={busy || undefined}
          onClick={busy ? undefined : onCancel}
          type="button"
          variant="outline"
        >
          {KEEP_DEVICE_LABEL}
        </Button>
        <Button
          aria-describedby={offline ? reasonId : undefined}
          aria-disabled={blocked || undefined}
          className={WRAPPING_LABEL_CLASS}
          onClick={blocked ? undefined : onRevoke}
          type="button"
          variant="destructive"
        >
          {busy ? REVOKING_LABEL : confirmLabel(endOtherSessions)}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The confirmation, in a dialog: the effect first (title and the two sentences), then the form. */
function RevokeBody(props: RevokeFormProps) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {REVOKE_TITLE}
          <span className="sr-only"> ({props.row.labelText})</span>
        </DialogTitle>
        <DialogDescription className="grid gap-2" render={<div />}>
          <p>{REVOKE_WARNING}</p>
          <p>{REVOKE_WARNING_NOTE}</p>
        </DialogDescription>
      </DialogHeader>
      <RevokeForm {...props} />
    </>
  );
}

const KIND_ICON: Readonly<Record<DeviceKind, typeof SmartphoneIcon>> = {
  computer: MonitorIcon,
  phone: SmartphoneIcon,
  tablet: TabletIcon,
  unknown: MonitorSmartphoneIcon,
};

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const Icon = KIND_ICON[kind];
  return <Icon />;
}

export function DeviceItem({
  actionError,
  busy,
  confirming,
  endOtherSessions,
  offline,
  onAsk,
  onCancel,
  onChoose,
  onRevoke,
  online,
  reasonId,
  row,
  sessionGone,
}: RowProps) {
  const askRef = useRef<HTMLButtonElement>(null);
  const cancelled = useRef<boolean>(false);
  const handleAsk = useCallback(() => onAsk(row.id), [onAsk, row.id]);
  const handleRevoke = useCallback(() => onRevoke(row.id), [onRevoke, row.id]);
  const handleChoose = useCallback(
    (checked: boolean) => onChoose(checked),
    [onChoose]
  );
  const handleCancel = useCallback(() => {
    cancelled.current = true;
    onCancel();
  }, [onCancel]);
  // Escape and a press outside are a cancel too, but not while the call runs
  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!(open || busy)) {
        handleCancel();
      }
    },
    [busy, handleCancel]
  );
  // back to "Revogar" after a cancel; after a revocation the row may be gone: the heading of the screen keeps the place,
  // unless the focus already went to another control outside the confirmation, which stays where it is
  const finalFocus = useCallback(() => {
    if (cancelled.current) {
      cancelled.current = false;
      return askRef.current;
    }
    if (
      focusIsLost() ||
      document.activeElement?.closest(CONFIRMATION_SELECTOR)
    ) {
      return document.getElementById(DEVICES_HEADING_ID);
    }
    return false;
  }, []);
  return (
    <ListBlock.Row
      className="flex-wrap items-start"
      tile={<DeviceIcon kind={row.kind} />}
    >
      <div
        className={cn(ROW_BODY_CLASS, "max-[40rem]:basis-[calc(100%-3rem)]")}
      >
        <div className={ROW_TEXT_CLASS}>
          <p className={NAME_CLASS}>{row.labelText}</p>
          <p className={cn(SUPPORT_CLASS, "overflow-hidden")}>
            <FactLine
              facts={[
                {
                  key: "registered",
                  content: (
                    <>
                      Registrado em{" "}
                      <span
                        className="whitespace-nowrap"
                        title={row.registeredText}
                      >
                        {row.registeredDay}
                      </span>
                    </>
                  ),
                },
                {
                  key: "last-seen",
                  content: (
                    <>
                      Visto por último{" "}
                      <span
                        className="whitespace-nowrap"
                        title={row.lastSeenText}
                      >
                        {row.lastSeenRecent}
                      </span>
                    </>
                  ),
                },
              ]}
              stackBelowSm
            />
          </p>
          {row.isCurrent && !sessionGone ? (
            <p className={SUPPORT_CLASS}>
              {online ? THIS_DEVICE_ONLINE_HELP : THIS_DEVICE_OFFLINE_HELP}
            </p>
          ) : null}
        </div>
        {row.isCurrent ? <Badge variant="outline">Este aparelho</Badge> : null}
      </div>
      {row.isCurrent ? null : (
        <>
          <Button
            aria-describedby={offline ? reasonId : undefined}
            aria-disabled={busy || offline || undefined}
            aria-label={`Revogar o aparelho ${row.labelText}`}
            className="max-[40rem]:ml-12 min-[40rem]:self-center"
            onClick={busy || offline ? undefined : handleAsk}
            ref={askRef}
            type="button"
            variant="outline"
          >
            Revogar
          </Button>
          <Dialog onOpenChange={handleOpenChange} open={confirming}>
            <DialogContent finalFocus={finalFocus} showCloseButton={false}>
              <RevokeBody
                actionError={actionError}
                busy={busy}
                endOtherSessions={endOtherSessions}
                offline={offline}
                onCancel={handleCancel}
                onChoose={handleChoose}
                onRevoke={handleRevoke}
                reasonId={reasonId}
                row={row}
              />
            </DialogContent>
          </Dialog>
        </>
      )}
    </ListBlock.Row>
  );
}
