import type { PaymentProfileReadModel } from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/ui/button";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import {
  connectionControlProps,
  useConnectionNoticeForm,
} from "../app-shell/connection-required-notice";
import { useConnectionReturn, workerAnswers } from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { focusLater } from "../lib/focus";
import { isRecord } from "../lib/is-record";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAULT_UNKNOWN,
  CHANGE_OUTCOME_UNKNOWN,
  commonFailureMessage,
  directWriteFaultMessage,
  isConnectionFailure,
  isPlatformCut,
  rpcErrorCode,
} from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useIsMobile } from "../lib/use-mobile";
import {
  blankDraft,
  blankRule,
  draftProblems,
  hasRepeatedRules,
  type ProfileDraft,
  profileDraft,
  profileDraftKey,
  type RuleDraft,
  ruleFieldId,
  ruleInput,
  savedContentKey,
} from "./payment-profile-draft";
import { PaymentProfileForm } from "./payment-profile-form";
import { PaymentProfileList } from "./payment-profile-list";
import {
  ScreenTitle,
  TITLE_ACTION_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import { ResultNotice } from "@/ui/result-notice";

const REPEATED_RULES_TEXT =
  "Remova regras repetidas para o mesmo método e combinação de parcelas.";

/** A save whose answer the connection cut: it may have been saved, so the text never says it was not. */
export const SAVE_NOT_CONFIRMED_TEXT =
  "Não deu para confirmar se a forma de receber foi salva. Toque em Fechar e conferir: se ela não estiver na lista, abra de novo e salve.";
/** A save whose answer did not come, that the server cut or that met a 5xx: it may have been saved. Null for any other failure. */
export function saveNotConfirmedText(cause: unknown): string | null {
  if (isPlatformCut(cause)) {
    return `O Polaris está ocupado. ${SAVE_NOT_CONFIRMED_TEXT}`;
  }
  const faultUnknown = directWriteFaultMessage(cause);
  if (faultUnknown !== undefined) {
    return faultUnknown;
  }
  return isConnectionFailure(cause) ? SAVE_NOT_CONFIRMED_TEXT : null;
}
/** An archive or restore whose answer did not come, that the server cut or that met a 5xx: the change may have been made. Null for any other failure. */
export function lifecycleNotConfirmedText(cause: unknown): string | null {
  if (isPlatformCut(cause)) {
    return CHANGE_CUT_BY_SERVER;
  }
  return (
    directWriteFaultMessage(cause) ??
    (isConnectionFailure(cause) ? CHANGE_OUTCOME_UNKNOWN : null)
  );
}
/** What the form and the page say once it was closed to check: the draft is kept, and so is the doubt. */
const MAYBE_SAVED_TEXT = "Esta forma de receber pode já ter sido salva.";
const CHECK_AND_CLOSE_LABEL = "Fechar e conferir";

/** Every doubt of a save that sends the person to "Fechar e conferir", with or without the prefix of the server's cut. */
export function offersCheckAndClose(uncertain: string | null): boolean {
  return (
    uncertain !== null &&
    (uncertain.includes(SAVE_NOT_CONFIRMED_TEXT) ||
      uncertain === CHANGE_FAULT_UNKNOWN)
  );
}

const GENERIC_ERROR_TEXT =
  "Não foi possível concluir. Revise os dados e tente novamente.";
const CONFLICT_NOT_READ_TEXT =
  "Esta forma de receber foi alterada em outro lugar. Atualize a lista e tente novamente.";
const LOAD_ERROR_TEXT =
  "Não foi possível carregar as formas de receber. Tente novamente.";

export function errorText(
  error: unknown,
  subject?: string,
  fallback = GENERIC_ERROR_TEXT
): string {
  const common = commonFailureMessage(error, subject, {
    directWrite: subject === undefined,
  });
  if (common !== undefined) {
    return common;
  }
  const code = isRecord(error) && "code" in error ? String(error.code) : "";
  if (code === "UNAUTHORIZED") {
    return subject === undefined
      ? "Não foi possível alterar a forma de receber."
      : fallback;
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return "Revise o método, as parcelas, o prazo e os valores das taxas.";
  }
  if (code === "CONFLICT") {
    return "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada.";
  }
  if (code === "NOT_FOUND") {
    return "Esta forma de receber não existe mais nesta loja.";
  }
  return fallback;
}

/** A save with no certain answer: what it sent, on which version. */
interface UnconfirmedSave {
  content: string;
  version: number;
}

/** What an edit learned since its form opened: the version the next save sends, and its saves with no certain answer. */
interface EditTrail {
  id: string;
  unconfirmed: UnconfirmedSave[];
  version: number;
}

function trailOf(
  trail: EditTrail | null,
  editing: PaymentProfileReadModel
): EditTrail {
  return trail?.id === editing.id
    ? trail
    : { id: editing.id, unconfirmed: [], version: editing.version };
}

/**
 * A row one version past a save and holding what it sent is that save: its version is the one to send. Further ahead,
 * someone else wrote in between, even if the content went back to what was sent.
 */
function followOwnSave(
  trail: EditTrail,
  rows: PaymentProfileReadModel[]
): EditTrail {
  const row = rows.find((profile) => profile.id === trail.id);
  if (!row) {
    return trail;
  }
  const content = savedContentKey(profileDraft(row));
  const own = trail.unconfirmed.some(
    (save) => save.version + 1 === row.version && save.content === content
  );
  return own ? { ...trail, version: row.version } : trail;
}

/**
 * The version an edit sends: the one of the row its form opened on, until the person is told that it changed, or their
 * own save with no certain answer is found on the row.
 */
function useEditVersion(
  loadProfiles: () => Promise<boolean>,
  rowsRef: RefObject<PaymentProfileReadModel[]>
) {
  const trailRef = useRef<EditTrail | null>(null);
  const forget = useCallback(() => {
    trailRef.current = null;
  }, []);
  const versionToSend = useCallback(
    async (editing: PaymentProfileReadModel) => {
      let trail = trailOf(trailRef.current, editing);
      // that save may be on the row already: the list is read before the change is sent again; if this read fails, the
      // last one that came back still says it, and the server refuses a version that moved since
      if (trail.unconfirmed.length > 0) {
        await loadProfiles();
        trail = followOwnSave(trail, rowsRef.current);
        trailRef.current = trail;
      }
      return trail.version;
    },
    [loadProfiles, rowsRef]
  );
  /** Taken once, from the reread the person is told about: a later change is warned about again. */
  const takeReread = useCallback(
    (editing: PaymentProfileReadModel) => {
      const row = rowsRef.current.find((profile) => profile.id === editing.id);
      if (row) {
        trailRef.current = {
          id: row.id,
          unconfirmed: [],
          version: row.version,
        };
      }
    },
    [rowsRef]
  );
  const keepUnconfirmed = useCallback(
    (editing: PaymentProfileReadModel | null, sent: string) => {
      if (editing) {
        const trail = trailOf(trailRef.current, editing);
        trailRef.current = {
          ...trail,
          unconfirmed: [
            ...trail.unconfirmed,
            { content: sent, version: trail.version },
          ],
        };
      }
    },
    []
  );
  return { forget, keepUnconfirmed, takeReread, versionToSend };
}

/** A restore refused for a version that moved or a profile that is gone cannot be sent again: the same "Desfazer" would fail the same way. */
function undoIsStale(cause: unknown): boolean {
  const code = rpcErrorCode(cause);
  return code === "CONFLICT" || code === "NOT_FOUND";
}

interface KeptDraft {
  draft: ProfileDraft;
  maybeSaved: boolean;
}

interface KeptEdit extends KeptDraft {
  profile: PaymentProfileReadModel;
}

/** "Desfazer" of the archived notice: off while a command runs or there is no connection, where it points at the shell's reason. */
function undoNoticeProps(
  undoProfile: PaymentProfileReadModel | null,
  onUndo: () => void,
  online: boolean,
  pending: boolean
) {
  return {
    onUndo: undoProfile ? onUndo : undefined,
    undoDisabled: !online || pending,
    undoReasonId: connectionControlProps(online)["aria-describedby"],
  };
}

/** State, not refs: the connection strip and the build swap are told again when a draft is kept or taken back. */
function useKeptDrafts() {
  const [keptNew, setKeptNew] = useState<KeptDraft | null>(null);
  const [keptEdit, setKeptEdit] = useState<KeptEdit | null>(null);
  const takeNew = useCallback(() => {
    setKeptNew(null);
    return keptNew;
  }, [keptNew]);
  // one slot for edits: opening another profile's drops what the previous one held
  const takeEdit = useCallback(
    (id: string) => {
      setKeptEdit(null);
      return keptEdit?.profile.id === id ? keptEdit : null;
    },
    [keptEdit]
  );
  const keep = useCallback(
    (
      editing: PaymentProfileReadModel | null,
      left: KeptDraft,
      typed: boolean
    ) => {
      // an edit left as it opened is not kept, even in doubt: it is read again from the list
      if (editing) {
        setKeptEdit(typed ? { ...left, profile: editing } : null);
      } else if (typed || left.maybeSaved) {
        setKeptNew(left);
      }
    },
    []
  );
  const hasKeptDraft = keptNew !== null || keptEdit !== null;
  return { hasKeptDraft, keep, takeEdit, takeNew };
}

/** The doubt of a save left behind is about that form: another one does not say it. */
function formUncertain(
  uncertain: string | null,
  maybeSaved: boolean
): string | null {
  return uncertain === MAYBE_SAVED_TEXT && !maybeSaved ? null : uncertain;
}

export function PaymentProfilesPage() {
  const { organizationId } = useCurrentOrganization();
  const phone = useIsMobile();
  const [profiles, setProfiles] = useState<PaymentProfileReadModel[]>([]);
  const [draft, setDraft] = useState<ProfileDraft>(blankDraft);
  const [editing, setEditing] = useState<PaymentProfileReadModel | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  // a refused save or action is fixed in the form; only a failed read can be tried again, in the list
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  // the profile as the archive left it (its new version): the "Desfazer" of the archived notice restores that one
  const [undoProfile, setUndoProfile] =
    useState<PaymentProfileReadModel | null>(null);
  // the list was not read for lack of a connection (not an empty list); read again when it returns
  const [notLoaded, setNotLoaded] = useState(false);
  // a change the connection cut: amber, the form stays, and it stays said after the list is read again
  const [uncertain, setUncertain] = useState<string | null>(null);
  // a create the connection cut may have been saved: the draft stays, and before it is sent again the list is checked
  const [maybeSaved, setMaybeSaved] = useState(false);
  const [duplicateAsk, setDuplicateAsk] = useState(false);
  const { hasKeptDraft, keep, takeEdit, takeNew } = useKeptDrafts();
  // the form is a dialog: it opens for a new profile or for an edit, and the draft is only cleared once it has closed
  const [formOpen, setFormOpen] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  // where the focus goes back to when the form closes without a message to read: what opened it
  const originRef = useRef<() => HTMLElement | null>(() => null);
  // the list stays on screen while it is read again after a save; the first read shows the skeleton, with "Carregando…" only for the screen reader
  const readOnce = useRef<boolean>(false);
  const [listRead, setListRead] = useState(false);
  const profilesRequest = useRef(0);
  // the state only changes on a later render, and a save needs the rows of a read as soon as it ends
  const serverRowsRef = useRef<PaymentProfileReadModel[]>([]);
  const onScreen = useRef<boolean>(false);
  const draftTyped =
    profileDraftKey(draft) !==
    profileDraftKey(editing ? profileDraft(editing) : blankDraft());
  // offline the notice says the typed text stays only when there is a form: the list was read, or a closed one kept a draft
  useConnectionNoticeForm(listRead || hasKeptDraft);
  useHoldSwap((!pending && draftTyped) || hasKeptDraft);

  // a notice says the last action; the undo belongs to that sentence and goes with it
  const showNotice = useCallback(
    (text: string | null, undoable: PaymentProfileReadModel | null = null) => {
      setNotice(text);
      setUndoProfile(undoable);
    },
    []
  );

  /** The focus moves in an effect, after the render that draws the message: a timer could run before it. */
  const focusFeedback = useFeedbackFocus(feedbackRef);

  // only a read: a save whose answer was cut is never sent again from here; it says whether this read was the one that
  // put a list on screen
  const loadProfiles = useCallback(async (): Promise<boolean> => {
    if (!onScreen.current) {
      return false;
    }
    profilesRequest.current += 1;
    const request = profilesRequest.current;
    const isLatest = () => request === profilesRequest.current;
    if (!readOnce.current) {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const result = await readWithRetry(
        (signal) =>
          orpcClient.paymentProfile.list(
            { organizationId, status: "all" },
            { signal }
          ),
        { isCurrent: isLatest }
      );
      if (!isLatest()) {
        return false;
      }
      serverRowsRef.current = result.profiles;
      setProfiles(result.profiles);
      setNotLoaded(false);
      readOnce.current = true;
      setListRead(true);
      return true;
    } catch (cause) {
      const offline =
        isLatest() && isConnectionFailure(cause) && !(await workerAnswers());
      // asked after the probe: a newer read may have concluded while it was out
      if (!isLatest()) {
        return false;
      }
      if (offline) {
        setNotLoaded(true);
      } else {
        setNotLoaded(false);
        setLoadError(errorText(cause, "as formas de receber", LOAD_ERROR_TEXT));
      }
      return false;
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [organizationId]);
  // another store's list is not the one that was read
  useEffect(() => {
    setListRead(false);
  }, [organizationId]);
  // declared before the read below, so each mount (StrictMode mounts twice) has the screen marked before it reads;
  // leaving the screen makes the read in progress a stale one: its call is cancelled and never tried again, and the
  // answer of a save or an archive that arrives later reads nothing (the change itself is not cancelled)
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
      profilesRequest.current += 1;
    };
  }, []);
  useEffect(() => {
    loadProfiles().catch(() => undefined);
  }, [loadProfiles]);
  const editVersion = useEditVersion(loadProfiles, serverRowsRef);
  // a version conflict means the list on screen is old: it is read now, the server has just answered; a create has no
  // version to be old. "The list was updated" is said only after a read that came back; without it the person is told to
  // update the list
  const failureTextAfterRead = useCallback(
    async (
      cause: unknown,
      hasVersion: boolean,
      edited?: PaymentProfileReadModel | null
    ) => {
      if (hasVersion && rpcErrorCode(cause) === "CONFLICT") {
        if (!(await loadProfiles())) {
          return CONFLICT_NOT_READ_TEXT;
        }
        if (edited) {
          editVersion.takeReread(edited);
        }
      }
      return errorText(cause);
    },
    [editVersion.takeReread, loadProfiles]
  );
  // an isolated cut (the Worker still answers): the list is read now, never the change sent again
  const readAgainIfAnswers = useCallback(() => {
    if (!onScreen.current) {
      return;
    }
    workerAnswers()
      .then((answers) => (answers ? loadProfiles() : undefined))
      .catch(() => undefined);
  }, [loadProfiles]);
  // the connection came back: the list that did not load, or that a cut save may have changed, is read again
  const online = useConnectionReturn(() => {
    if (notLoaded || uncertain || (loadError !== null && !listRead)) {
      loadProfiles().catch(() => undefined);
    }
  });
  const handleRetry = useCallback(() => {
    loadProfiles().catch(() => undefined);
  }, [loadProfiles]);
  const listLoading = loading && online;
  const listNotLoaded = notLoaded || (loading && !online);
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    Boolean(loadError) && !listLoading && !listNotLoaded
  );

  /** Changing a field takes away what was said about the fields and about the last save: it is old news. */
  const clearStaleMessages = useCallback(() => {
    setFieldErrors({});
    setError(null);
  }, []);
  const updateRule = useCallback(
    (draftId: string, changes: Partial<RuleDraft>) => {
      clearStaleMessages();
      setDraft((current) => ({
        ...current,
        rules: current.rules.map((rule) =>
          rule.draftId === draftId ? { ...rule, ...changes } : rule
        ),
      }));
    },
    [clearStaleMessages]
  );
  const handleNameChange = useCallback(
    (name: string) => {
      clearStaleMessages();
      setDuplicateAsk(false);
      setDraft((current) => ({ ...current, name }));
    },
    [clearStaleMessages]
  );
  const handleAddRule = useCallback(() => {
    const rule = blankRule();
    setDraft((current) => ({ ...current, rules: [...current.rules, rule] }));
    focusLater(() =>
      document.getElementById(ruleFieldId(rule, "method"))?.focus()
    );
  }, []);
  const handleRemoveRule = useCallback((draftId: string) => {
    setFieldErrors({});
    setDraft((current) => ({
      ...current,
      rules: current.rules.filter((rule) => rule.draftId !== draftId),
    }));
    // the button that was pressed is gone: the focus goes to the one that adds a rule, not to the top of the page
    focusLater(() => document.getElementById("payment-add-rule")?.focus());
  }, []);

  const openForm = useCallback(
    (profile: PaymentProfileReadModel | null, kept: KeptDraft | null) => {
      setEditing(profile);
      setDraft(kept?.draft ?? (profile ? profileDraft(profile) : blankDraft()));
      setMaybeSaved(kept?.maybeSaved ?? false);
      // a save of the other form takes the page's messages away, and the doubt of this one is said again
      if (kept?.maybeSaved) {
        setUncertain(MAYBE_SAVED_TEXT);
      }
      setDuplicateAsk(false);
      setFieldErrors({});
      setError(null);
      showNotice(null);
      setFormOpen(true);
    },
    [showNotice]
  );
  const handleNew = useCallback(() => {
    originRef.current = () => newButtonRef.current;
    openForm(null, takeNew());
  }, [openForm, takeNew]);
  /** "Cancelar": the form closes and what was typed is thrown away, and with it the doubt about a save. */
  const handleCancelEdit = useCallback(() => {
    if (maybeSaved) {
      setMaybeSaved(false);
      setUncertain(null);
    }
    setDuplicateAsk(false);
    setFormOpen(false);
    setFieldErrors({});
    setError(null);
  }, [maybeSaved]);
  /** Esc, "Fechar" and "Fechar e conferir": the form closes and the draft stays, in memory, with the doubt. */
  const handleDismiss = useCallback(() => {
    keep(editing, { draft, maybeSaved }, draftTyped);
    if (maybeSaved) {
      setUncertain(MAYBE_SAVED_TEXT);
    }
    setDuplicateAsk(false);
    setFormOpen(false);
    setFieldErrors({});
    setError(null);
  }, [draft, draftTyped, editing, keep, maybeSaved]);
  /** Emptying the form here loses nothing: what was kept is in its slot. */
  const handleFormClosed = useCallback(() => {
    setEditing(null);
    setDraft(blankDraft());
    setFieldErrors({});
  }, []);
  /**
   * What the save said takes the focus when the form closes; a cancel (the notice was cleared when it opened) goes
   * back to what opened the form, even with the warning of a cut connection still on screen.
   */
  const finalFocus = useCallback(
    () => (notice ? feedbackRef.current : null) ?? originRef.current() ?? true,
    [notice]
  );

  const saveProfile = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // offline nothing leaves and nothing typed is touched: the button says why
      if (!(online && draft.rules.length)) {
        return;
      }
      const problems = draftProblems(draft);
      setFieldErrors(problems);
      const [firstProblem] = Object.keys(problems);
      if (firstProblem) {
        // said at the field, with what is accepted; nothing goes to the server and nothing typed is touched (U-29)
        setError(null);
        showNotice(null);
        focusLater(() => document.getElementById(firstProblem)?.focus());
        return;
      }
      if (hasRepeatedRules(draft.rules)) {
        setError(REPEATED_RULES_TEXT);
        showNotice(null);
        focusFeedback();
        return;
      }
      // sent again after a cut answer: the profile may be on the list already (the name is not unique in the base)
      const wanted = draft.name.trim().toLowerCase();
      if (
        maybeSaved &&
        !editing &&
        !duplicateAsk &&
        profiles.some((profile) => profile.name.trim().toLowerCase() === wanted)
      ) {
        setDuplicateAsk(true);
        setError(null);
        showNotice(null);
        focusFeedback();
        return;
      }
      setPending(true);
      setError(null);
      showNotice(null);
      setUncertain(null);
      let saved = false;
      const sentContent = savedContentKey(draft);
      try {
        const rules = draft.rules.map(ruleInput);
        const name = draft.name.trim();
        if (editing) {
          await orpcClient.paymentProfile.update({
            expectedVersion: await editVersion.versionToSend(editing),
            id: editing.id,
            name,
            organizationId,
            rules,
          });
          editVersion.forget();
          showNotice(`Forma de receber “${name}” atualizada.`);
        } else {
          await orpcClient.paymentProfile.create({
            name,
            organizationId,
            rules,
          });
          showNotice(`Forma de receber “${name}” criada.`);
        }
        setMaybeSaved(false);
        setDuplicateAsk(false);
        setFormOpen(false);
        saved = true;
        await loadProfiles();
      } catch (cause) {
        const notConfirmed = saveNotConfirmedText(cause);
        if (notConfirmed === null) {
          setError(
            await failureTextAfterRead(cause, editing !== null, editing)
          );
        } else {
          editVersion.keepUnconfirmed(editing, sentContent);
          setUncertain(notConfirmed);
          setMaybeSaved(true);
          readAgainIfAnswers();
        }
      } finally {
        setPending(false);
        // a save closes the form and the focus goes to the notice when it has closed (`finalFocus`); what failed is
        // said inside the form, which is still open
        if (!saved) {
          focusFeedback();
        }
      }
    },
    [
      draft,
      duplicateAsk,
      editing,
      editVersion.forget,
      editVersion.keepUnconfirmed,
      editVersion.versionToSend,
      focusFeedback,
      loadProfiles,
      maybeSaved,
      online,
      organizationId,
      profiles,
      failureTextAfterRead,
      readAgainIfAnswers,
    ]
  );
  const editProfile = useCallback(
    (profile: PaymentProfileReadModel) => {
      // the "Editar" of the profile that opened the form
      originRef.current = () =>
        rootRef.current?.querySelector<HTMLElement>(
          `[data-profile-id="${profile.id}"] [data-profile-edit]`
        ) ?? null;
      const kept = takeEdit(profile.id);
      // a form opened from the list starts from its row; a kept one keeps what it learned
      if (!kept) {
        editVersion.forget();
      }
      openForm(kept?.profile ?? profile, kept);
    },
    [editVersion.forget, openForm, takeEdit]
  );
  const changeLifecycle = useCallback(
    async (profile: PaymentProfileReadModel, isUndo = false) => {
      setPending(true);
      setError(null);
      // the undo keeps the archived notice (and its button) until the restore works: a failure can be tried again
      if (!isUndo) {
        showNotice(null);
      }
      setUncertain(null);
      try {
        const input = {
          expectedVersion: profile.version,
          id: profile.id,
          organizationId,
        };
        if (profile.status === "active") {
          const result = await orpcClient.paymentProfile.archive(input);
          showNotice(
            `Forma de receber “${profile.name}” arquivada.`,
            result.changed ? result.profile : null
          );
        } else {
          await orpcClient.paymentProfile.restore(input);
          showNotice(`Forma de receber “${profile.name}” restaurada.`);
        }
        await loadProfiles();
      } catch (cause) {
        const doubt = lifecycleNotConfirmedText(cause);
        if (doubt === null) {
          setError(await failureTextAfterRead(cause, true));
          if (undoIsStale(cause)) {
            showNotice(null);
          }
        } else {
          showNotice(null);
          setUncertain(doubt);
          readAgainIfAnswers();
        }
      } finally {
        setPending(false);
        focusFeedback();
      }
    },
    [
      focusFeedback,
      loadProfiles,
      organizationId,
      failureTextAfterRead,
      readAgainIfAnswers,
      showNotice,
    ]
  );
  const handleLifecycle = useCallback(
    (profile: PaymentProfileReadModel) => {
      // offline nothing leaves: the button says why (aria-describedby on the notice)
      if (online) {
        changeLifecycle(profile).catch(() => undefined);
      }
    },
    [changeLifecycle, online]
  );
  const handleUndoArchive = useCallback(() => {
    if (undoProfile && online && !pending) {
      changeLifecycle(undoProfile, true).catch(() => undefined);
    }
  }, [changeLifecycle, online, pending, undoProfile]);

  const newButton = (
    <Button
      className={TITLE_ACTION_CLASS}
      disabled={pending}
      onClick={handleNew}
      ref={newButtonRef}
      type="button"
    >
      <PlusIcon aria-hidden="true" data-icon="inline-start" />
      Nova forma de receber
    </Button>
  );
  const visibleProfiles = profiles.filter(
    (profile) => showArchived || profile.status === "active"
  );
  return (
    <div ref={rootRef}>
      <div className="grid gap-4">
        {/* in the tab, from 760 px, the title is only for a screen reader: a box here would add a second 16 px gap to the page grid */}
        <header className={phone ? "grid gap-1" : "contents"}>
          <TitleLine action={phone ? newButton : undefined} tabNamesIt={!phone}>
            <ScreenTitle ref={retryFocus.title} tabIndex={-1}>
              Formas de receber
            </ScreenTitle>
          </TitleLine>
        </header>
        {/* while the form is open it covers this part of the screen: what the actions say is said inside it */}
        {formOpen ? null : (
          <ResultNotice
            error={error}
            notice={notice}
            regionRef={feedbackRef}
            uncertain={uncertain}
            {...undoNoticeProps(
              undoProfile,
              handleUndoArchive,
              online,
              pending
            )}
          />
        )}
        <PaymentProfileForm
          dirty={draftTyped}
          draft={draft}
          editingName={editing ? editing.name : null}
          errors={fieldErrors}
          feedback={
            formOpen ? (
              <ResultNotice
                error={error}
                notice={null}
                regionRef={feedbackRef}
                uncertain={formUncertain(uncertain, maybeSaved)}
                uncertainAction={
                  maybeSaved && offersCheckAndClose(uncertain)
                    ? { label: CHECK_AND_CLOSE_LABEL, onClick: handleDismiss }
                    : undefined
                }
                warning={
                  duplicateAsk
                    ? `Já existe uma forma de receber chamada “${draft.name.trim()}” na lista.`
                    : null
                }
              />
            ) : null
          }
          finalFocus={finalFocus}
          onAddRule={handleAddRule}
          onCancel={handleCancelEdit}
          onClosed={handleFormClosed}
          confirmDuplicate={duplicateAsk}
          onDismiss={handleDismiss}
          online={online}
          onNameChange={handleNameChange}
          onRemoveRule={handleRemoveRule}
          onSubmit={saveProfile}
          onUpdateRule={updateRule}
          open={formOpen}
          pending={pending}
        />
        <div className="grid items-start gap-4">
          <PaymentProfileList
            action={phone ? undefined : newButton}
            hasAnyProfile={profiles.length > 0}
            includeArchived={showArchived}
            loadError={loadError}
            loading={listLoading}
            notLoaded={listNotLoaded}
            onBlur={retryFocus.onBlur}
            onChangeLifecycle={handleLifecycle}
            onEdit={editProfile}
            onFocus={retryFocus.onFocus}
            onIncludeArchivedChange={setShowArchived}
            online={online}
            onRetry={handleRetry}
            pending={pending}
            profiles={visibleProfiles}
          />
        </div>
      </div>
    </div>
  );
}
