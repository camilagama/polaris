import type { CategoryReadModel } from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/ui/button";
import { HelpTip } from "@/ui/help-tip";
import { ResultNotice } from "@/ui/result-notice";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import {
  connectionControlProps,
  useConnectionNoticeForm,
} from "../app-shell/connection-required-notice";
import { ScreenTitle, TitleLine, useInTab } from "../app-shell/screen-title";
import { useShowSessionEndedNotice } from "../app-shell/session-ended-notice";
import { FormDialogFrame } from "../expenses/form-dialog-frame";
import { useFormDialog } from "../expenses/use-form-dialog";
import {
  useConnectionOnline,
  useConnectionReturn,
} from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { type NewestRead, overtakenResult } from "../lib/newest-read";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { rpcErrorCode } from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import {
  undoIsStale,
  useDropRestoredUndo,
} from "../lib/use-drop-restored-undo";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import {
  type CategoryAction,
  type CategoryFailure,
  type CategoryListStatus,
  categoryActionNotice,
  categoryErrorMessage,
  categoryErrorRereadsList,
  categoryRefusalIsFinal,
  categoryRefusalMessage,
  categoryWriteInDoubt,
  STATUS_OPTIONS,
} from "./categories-model";
import { type CategoryDraft, CategoryForm } from "./category-form";
import { CategoryList } from "./category-list";
import { LoadErrorNotice } from "./products-page-parts";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

/** The rename carries no version: sending the name the dialog opened with would undo a rename made elsewhere. */
function keepsName(
  editing: CategoryReadModel | null,
  name: string,
  unansweredRenames: ReadonlySet<string>
): boolean {
  return (
    editing !== null &&
    name.trim() === editing.name.trim() &&
    !unansweredRenames.has(editing.id)
  );
}

interface PageNotice {
  /** The category as the archive answered with it, the one "Desfazer" restores; `null` without that offer. */
  archived: CategoryReadModel | null;
  text: string;
}

/** A category carries no version: the time of its last change tells which of two states of it is the newer. */
function versioned({ id, status, updatedAt }: CategoryReadModel) {
  return { id, status, version: Date.parse(updatedAt) };
}

function actionNotice(
  action: CategoryAction,
  { category, changed }: { category: CategoryReadModel; changed: boolean }
): PageNotice {
  return {
    archived: action === "archive" && changed ? category : null,
    text: categoryActionNotice(action, category.name, changed),
  };
}

/**
 * Categorias on the interface v5.1 (components of `src/ui`, no sheet of its own). It works only with a connection:
 * it reads and writes on the server, so the strip of the offline notice says so (U-54).
 */
export function CategoriesPage() {
  const { organizationId } = useCurrentOrganization();
  const [status, setStatus] = useState<CategoryListStatus>("active");
  const [categories, setCategories] = useState<CategoryReadModel[]>([]);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  // false once a failed read takes the list off: the box it brings back was not asked for then
  const [deleteJustAsked, setDeleteJustAsked] = useState(false);
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // every command in flight, as `action:id` (or "create"): each one leaves only when its own answer comes
  const [inFlight, setInFlight] = useState<readonly string[]>([]);
  const busy = inFlight.length > 0;
  const start = useCallback(
    (command: string) => setInFlight((commands) => [...commands, command]),
    []
  );
  const finish = useCallback(
    (command: string) =>
      setInFlight((commands) => commands.filter((each) => each !== command)),
    []
  );
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const feedbackRef = useRef<HTMLDivElement>(null);
  // the list read again after a save keeps its rows (a refusal reads through loadList and never shows the skeleton): the
  // row that opened the dialog holds the focus on return, and the list does not blink into the skeleton under the notice
  const keepRowsOnRead = useRef(false);
  const online = useConnectionOnline();

  /**
   * The result of an action on a row is said at the top of the screen, and a person far down the list is taken to it
   * (the row is gone: the menu, the confirmation). A category made or renamed in the dialog is said there too, but the
   * focus goes back to what opened the dialog.
   */
  const focusFeedback = useFeedbackFocus(feedbackRef);
  const showSessionNotice = useShowSessionEndedNotice(feedbackRef);
  // refused for lack of a session, the focus belongs to the shell's notice: it is what resolves it
  const focusResult = useCallback(
    (refusal: unknown) => {
      if (rpcErrorCode(refusal) === "UNAUTHORIZED") {
        showSessionNotice();
      } else {
        focusFeedback();
      }
    },
    [focusFeedback, showSessionNotice]
  );

  const mounted = useRef<boolean>(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const readSequence = useRef(0);
  const newestRead = useRef<NewestRead | null>(null);

  /**
   * Every read of the list, from the effect or from a refusal, takes a number: only the newest writes the rows and the
   * load error, and one overtaken stops trying. It resolves to false only when the read that answers for the screen
   * failed; an overtaken one resolves to what the newer one resolves to.
   */
  const loadList = useCallback((): Promise<boolean> => {
    readSequence.current += 1;
    const token = readSequence.current;
    const isCurrent = () => mounted.current && readSequence.current === token;
    const read = readWithRetry(
      (signal) =>
        orpcClient.category.list({ organizationId, status }, { signal }),
      { isCurrent }
    ).then(
      ({ categories: result }) => {
        if (isCurrent()) {
          setCategories(result);
          setIsLoading(false);
          return true;
        }
        return overtakenResult(newestRead.current, token, mounted.current);
      },
      (cause: unknown) => {
        if (isCurrent()) {
          setLoadError(categoryErrorMessage(cause));
          setDeleteJustAsked(false);
          setIsLoading(false);
          return false;
        }
        return overtakenResult(newestRead.current, token, mounted.current);
      }
    );
    newestRead.current = { promise: read, token };
    return read;
  }, [organizationId, status]);

  useEffect(() => {
    const keepRows = keepRowsOnRead.current;
    keepRowsOnRead.current = false;
    setIsLoading(!keepRows);
    setLoadError(null);
    loadList();
  }, [loadList, refreshVersion]);

  const refresh = useCallback(
    () => setRefreshVersion((version) => version + 1),
    []
  );
  // the error notice takes the place of the list, so with it on screen there is no list to keep
  useConnectionReturn(() => {
    if (loadError !== null) {
      refresh();
    }
  });
  // a closed form holds nothing, so the screen holds for the drafts it left, or the tab is dropped and they go with
  // it. A category known to be gone has no form to bring its draft back, so that one holds nothing
  const [hasNewDraft, setHasNewDraft] = useState(false);
  const [renameDraftOf, setRenameDraftOf] = useState<string | null>(null);
  useHoldSwap(hasNewDraft || renameDraftOf !== null);
  const goneCategories = useRef(new Set<string>());
  const forgetDraftOf = useCallback((categoryId: string) => {
    goneCategories.current.add(categoryId);
    setRenameDraftOf((of) => (of === categoryId ? null : of));
  }, []);
  const refusalMessage = useCallback(
    async (
      cause: unknown,
      action: CategoryFailure,
      categoryId?: string,
      categoryName?: string
    ) => {
      if (categoryWriteInDoubt(cause)) {
        // the sentence does not depend on the read, which retries for seconds when the server keeps failing
        setLoadError(null);
        loadList();
        return categoryErrorMessage(cause, action);
      }
      if (!categoryErrorRereadsList(cause)) {
        return categoryErrorMessage(cause, action, categoryName);
      }
      if (categoryId) {
        forgetDraftOf(categoryId);
      }
      setLoadError(null);
      const listRead = await loadList();
      return categoryRefusalMessage(cause, action, listRead);
    },
    [forgetDraftOf, loadList]
  );

  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadError !== null
  );
  const listFocus = useFocusTitleWhenGone(loadError === null, retryFocus.title);

  const clearFormError = useCallback(() => setFormError(null), []);
  // not `categoryFormOrigin`: a row off the screen when the dialog closes (being read again, or gone) gives the title,
  // as "Nova categoria" is not there on every tab
  const originOf = useCallback(
    (next: CategoryReadModel | "new") => () =>
      document.querySelector<HTMLElement>(
        next === "new"
          ? "[data-category-new]"
          : `[data-category-id="${next.id}"] [data-category-menu]`
      ) ?? retryFocus.title.current,
    [retryFocus.title]
  );
  const form = useFormDialog<CategoryReadModel, CategoryDraft>({
    busy,
    onOpen: clearFormError,
    originOf,
  });
  const { close, editing, onDraftChange, openForm } = form;
  const renamingId = useRef<string | null>(null);
  renamingId.current = editing?.id ?? null;
  const handleDraftChange = useCallback(
    (draft: CategoryDraft | null) => {
      onDraftChange(draft);
      const of = renamingId.current;
      if (of === null) {
        setHasNewDraft(draft !== null);
      } else {
        setRenameDraftOf(draft && !goneCategories.current.has(of) ? of : null);
      }
    },
    [onDraftChange]
  );
  const closeForm = useCallback(() => {
    close();
    if (renamingId.current === null) {
      setHasNewDraft(false);
    } else {
      setRenameDraftOf(null);
    }
  }, [close]);
  const handleNew = useCallback(() => openForm("new"), [openForm]);
  const listShown = !isLoading && loadError === null;
  useConnectionNoticeForm(
    listShown || form.open || hasNewDraft || renameDraftOf !== null
  );

  const savingForm = inFlight.some(
    (command) => command === "create" || command.startsWith("rename:")
  );

  // a rename with no answer may have been saved: until one of that category goes through, saving sends any name
  const unansweredRenames = useRef(new Set<string>());

  const finishSave = useCallback(
    (said: string) => {
      setNotice({ archived: null, text: said });
      closeForm();
      keepRowsOnRead.current = true;
      refresh();
    },
    [closeForm, refresh]
  );

  const handleSave = useCallback(
    async (name: string) => {
      // offline nothing leaves and nothing typed is touched: the button says why; a form that is already closing
      // sends nothing
      if (!(online && form.open)) {
        return;
      }
      setFormError(null);
      setError(null);
      if (keepsName(editing, name, unansweredRenames.current)) {
        finishSave(NOTHING_CHANGED_TEXT);
        return;
      }
      const action = editing ? "rename" : "create";
      const command = editing ? `rename:${editing.id}` : "create";
      start(command);
      setNotice(null);
      try {
        if (editing) {
          const result = await orpcClient.category.rename({
            id: editing.id,
            name,
            organizationId,
          });
          unansweredRenames.current.delete(editing.id);
          finishSave(
            result.changed
              ? `Categoria “${result.category.name}” renomeada.`
              : NOTHING_CHANGED_TEXT
          );
        } else {
          const category = await orpcClient.category.create({
            name,
            organizationId,
          });
          finishSave(`Categoria “${category.name}” adicionada.`);
        }
      } catch (cause: unknown) {
        if (editing && categoryWriteInDoubt(cause)) {
          unansweredRenames.current.add(editing.id);
        }
        setFormError(await refusalMessage(cause, action, editing?.id));
      } finally {
        finish(command);
      }
    },
    [
      editing,
      finish,
      finishSave,
      form.open,
      online,
      organizationId,
      refusalMessage,
      start,
    ]
  );

  // read when an answer comes: the box or the dialog open then may not be the one open at the send
  const askingId = useRef<string | null>(null);
  askingId.current = pendingDeleteId;
  const dialogOpen = useRef<boolean>(false);
  dialogOpen.current = form.open;

  const dropOffer = useCallback(
    (categoryId: string) =>
      setNotice((said) => (said?.archived?.id === categoryId ? null : said)),
    []
  );

  const runAction = useCallback(
    async (
      category: CategoryReadModel,
      action: CategoryAction,
      isUndo = false
    ) => {
      if (!online) {
        return;
      }
      const command = `${action}:${category.id}`;
      start(command);
      setError(null);
      // the undo keeps the archived notice (and its button) until the restore works: a failure can be tried again
      if (!isUndo) {
        setNotice(null);
      }
      let refusal: unknown;
      try {
        const result = await orpcClient.category[action]({
          id: category.id,
          organizationId,
        });
        setNotice(actionNotice(action, result));
        // only its own, here and on a refusal: the person may have opened another row's meanwhile
        setPendingDeleteId((id) => (id === category.id ? null : id));
        if (action === "delete") {
          forgetDraftOf(category.id);
        }
        // the skeleton would mount another row's box again, and it would take the focus from the notice
        if (askingId.current !== null && askingId.current !== category.id) {
          // with the rows on screen, the answer is shown before the read; starting the read here, not in the effect,
          // leaves no gap for an older one to write the old state back
          setCategories((rows) =>
            rows
              .map((row) => (row.id === category.id ? result.category : row))
              .filter((row) => row.status === status)
          );
          setLoadError(null);
          loadList();
        } else {
          refresh();
        }
      } catch (cause: unknown) {
        refusal = cause;
        setError(
          await refusalMessage(cause, action, category.id, category.name)
        );
        // only its own notice: another row may have been archived while this one was on the way
        if (isUndo && undoIsStale(cause)) {
          dropOffer(category.id);
        }
        if (action === "delete" && categoryRefusalIsFinal(cause)) {
          setPendingDeleteId((id) => (id === category.id ? null : id));
        }
      } finally {
        finish(command);
        // a row no longer has the focus, even if its control left without a blur
        listFocus.release();
        // an open dialog keeps it: the notice is drawn on the page behind
        if (!dialogOpen.current) {
          focusResult(refusal);
        }
      }
    },
    [
      dropOffer,
      finish,
      focusResult,
      forgetDraftOf,
      listFocus.release,
      loadList,
      online,
      organizationId,
      refresh,
      refusalMessage,
      start,
      status,
    ]
  );
  const handleArchive = useCallback(
    (category: CategoryReadModel) => runAction(category, "archive"),
    [runAction]
  );
  const handleRestore = useCallback(
    (category: CategoryReadModel) => runAction(category, "restore"),
    [runAction]
  );
  const handleDelete = useCallback(
    (category: CategoryReadModel) => runAction(category, "delete"),
    [runAction]
  );

  const handleRenameStart = useCallback(
    (category: CategoryReadModel) => {
      setPendingDeleteId(null);
      openForm(category);
    },
    [openForm]
  );
  const handleDeleteStart = useCallback((category: CategoryReadModel) => {
    setPendingDeleteId(category.id);
    setDeleteJustAsked(true);
  }, []);
  const handleDeleteCancel = useCallback(() => setPendingDeleteId(null), []);

  const archived = notice?.archived ?? null;
  const handleUndo = useCallback(() => {
    if (archived) {
      runAction(archived, "restore", true);
    }
  }, [archived, runAction]);
  const archivedRow = useMemo(
    () => (archived ? versioned(archived) : null),
    [archived]
  );
  const versionedRows = useMemo(() => categories.map(versioned), [categories]);
  const dropNotice = useCallback(() => setNotice(null), []);
  useDropRestoredUndo({
    archived: archivedRow,
    drop: dropNotice,
    error,
    feedbackRef,
    focusFeedback,
    notice: notice?.text ?? null,
    rows: versionedRows,
  });

  const inTab = useInTab();

  const handleStatus = useCallback((next: CategoryListStatus) => {
    setStatus(next);
    setPendingDeleteId(null);
    setError(null);
    setNotice(null);
  }, []);

  const help = (
    <HelpTip about="Categorias">
      Agrupam os produtos do catálogo. As categorias de despesa ficam em
      Despesas.
    </HelpTip>
  );

  return (
    <div className="grid gap-4">
      {/* in the tab the title is only for a screen reader and the (i) is in the filter line: a box here would add a 16 px gap to the page grid */}
      <header className={inTab ? "contents" : "grid gap-1"}>
        <TitleLine tabNamesIt>
          <ScreenTitle
            help={inTab ? undefined : help}
            ref={retryFocus.title}
            tabIndex={-1}
          >
            Categorias
          </ScreenTitle>
        </TitleLine>
      </header>
      <ResultNotice
        className={REGISTRY_LIST_WIDTH}
        error={error}
        notice={notice?.text}
        onUndo={archived ? handleUndo : undefined}
        regionRef={feedbackRef}
        undoDisabled={busy || !online}
        undoReasonId={connectionControlProps(online)["aria-describedby"]}
      />
      <div
        className={`flex min-w-0 flex-wrap items-center gap-3 ${REGISTRY_LIST_WIDTH}`}
        data-status-line=""
      >
        <SegmentedFilter
          disabled={busy}
          label="Estado das categorias"
          onSelect={handleStatus}
          options={STATUS_OPTIONS}
          value={status}
        />
        {inTab ? help : null}
        {status === "active" ? (
          <Button
            className="ml-auto"
            data-category-new=""
            disabled={busy}
            onClick={handleNew}
            type="button"
            variant="outline"
          >
            <PlusIcon aria-hidden="true" data-icon="inline-start" />
            Nova categoria
          </Button>
        ) : null}
      </div>
      <FormDialogFrame form={form}>
        <CategoryForm
          disabled={busy}
          editing={editing}
          feedback={formError}
          keptDraft={form.keptDraft}
          key={form.formKey}
          onCancel={closeForm}
          onDraftChange={handleDraftChange}
          onSave={handleSave}
          saving={savingForm}
        />
      </FormDialogFrame>
      {loadError ? (
        <LoadErrorNotice
          message={loadError}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={refresh}
        />
      ) : (
        // focus and blur only bubble up from the rows, to know whether the focus was on them when a failed read takes the list off
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: not an interaction of the block itself
        // biome-ignore lint/a11y/noStaticElementInteractions: see above
        <div
          className="min-w-0"
          onBlur={listFocus.onBlur}
          onFocus={listFocus.onFocus}
        >
          <CategoryList
            categories={categories}
            focusDeleteConfirm={deleteJustAsked}
            isLoading={isLoading}
            onArchive={handleArchive}
            onDelete={handleDelete}
            onDeleteCancel={handleDeleteCancel}
            onDeleteStart={handleDeleteStart}
            online={online}
            onRenameStart={handleRenameStart}
            onRestore={handleRestore}
            pendingAction={inFlight.join(" ") || null}
            pendingDeleteId={pendingDeleteId}
            status={status}
          />
        </div>
      )}
    </div>
  );
}
