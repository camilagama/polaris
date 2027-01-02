import type {
  ExpenseCategoryReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import {
  type MouseEvent,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/ui/button";
import { HelpTip } from "@/ui/help-tip";
import { SectionTabContent, SectionTabs } from "@/ui/section-tabs";
import { replaceAddress } from "../app-shell/address";
import {
  ScreenTitle,
  TITLE_CREATE_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import {
  connectionControlProps,
  useConnectionNoticeForm,
} from "../app-shell/connection-required-notice";
import {
  useConnectionOnline,
  useConnectionReturn,
} from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { invalidatePreviousWindow } from "../home/previous-window-copy";
import { browserStorage } from "../lib/current-organization-model";
import { focusIsLost, focusLater } from "../lib/focus";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { orpcClient } from "../lib/orpc";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { markPeriodSummaryStale } from "../lib/period-summary-stale";
import {
  type CategoryChange,
  ExpenseCategoriesPanel,
} from "./expense-categories-panel";
import { ExpenseByCategory } from "./expense-by-category";
import { LoadError } from "./expense-fields";
import { ExpenseForm } from "./expense-form";
import {
  addressWithoutExpenseRequest,
  requestedExpenseMonth,
  requestsNewExpense,
} from "./expense-month-link";
import { ExpenseFiltersBar, focusFilterAfterClear } from "./expense-filters";
import { ExpenseList } from "./expense-list";
import {
  categoryFieldsDiffer,
  type ExpenseDraft,
  type ExpenseInput,
  formatMonthLabel,
  monthOfDay,
} from "./expense-model";
import { ExpenseRulesPanel } from "./expense-rules-panel";
import { EXPENSE_VIEWS, useExpenseView } from "./expense-view";
import { MonthPicker } from "./month-picker";
import { useCommandRunner } from "./use-command-runner";
import { useExpenseCategories } from "./use-expense-categories";
import { type ExpenseFilters, useExpenseList } from "./use-expense-list";
import { FormDialogFrame } from "./form-dialog-frame";
import { useFormDialog } from "./use-form-dialog";
import { useUnansweredEdits } from "./use-unanswered-edits";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { useStoreToday } from "../lib/use-store-today";
import { ResultAlert } from "@/ui/result-notice";

type StatusChange = "restore" | "void";

/**
 * What the person chose. While `chosenMonth` is null the month follows the store's day, so it moves to the new month
 * at the turn (one read of the list); a month picked by hand stays, and the turn reads nothing.
 */
interface ExpenseChoices {
  categoryId: string;
  chosenMonth: string | null;
  status: ExpenseFilters["status"];
}

function restoredMessage(competenceOn: string, shownMonth: string): string {
  const month = monthOfDay(competenceOn);
  return month === shownMonth
    ? "Despesa reativada."
    : `Despesa reativada. Ela pertence a ${formatMonthLabel(month)}, que não é o mês exibido.`;
}

function savedMessage(
  edited: ExpenseReadModel | null,
  competenceOn: string,
  shownMonth: string
): string {
  const base = edited ? "Despesa atualizada." : "Despesa registrada.";
  const month = monthOfDay(competenceOn);
  const saved =
    month === shownMonth
      ? base
      : `${base} Ela pertence a ${formatMonthLabel(month)}, que não é o mês exibido.`;
  // the edit of an occurrence does not reach its rule: the next ones keep what the rule says
  return edited?.recurringRuleId
    ? `${saved} Só esta mudou. Para as próximas, edite em Recorrentes.`
    : saved;
}

function voidedMessage({
  description,
  recurringRuleId,
}: ExpenseReadModel): string {
  const voided = `Despesa “${description}” anulada.`;
  return recurringRuleId
    ? `${voided} Só esta: para parar as próximas, pause em Recorrentes.`
    : voided;
}

/**
 * The filters that would keep the saved expense off the list of the month on screen come off; `null` when none does.
 * One of another month leaves them alone: the notice says where it went.
 */
function filtersShowing(
  saved: Pick<ExpenseInput, "categoryId" | "competenceOn">,
  shown: ExpenseFilters
): Pick<ExpenseFilters, "categoryId" | "status"> | null {
  const categoryId =
    shown.categoryId === saved.categoryId ? shown.categoryId : "";
  if (
    monthOfDay(saved.competenceOn) !== shown.month ||
    (shown.status === "active" && categoryId === shown.categoryId)
  ) {
    return null;
  }
  return { categoryId, status: "active" };
}

/** The home's copy of the days before the month no longer holds once an expense of a past competence changed here. */
function dropPreviousWindow(organizationId: string, competences: string[]) {
  for (const competenceOn of competences) {
    invalidatePreviousWindow(browserStorage(), organizationId, competenceOn);
  }
}

export function Heading({
  busy,
  onNew,
  titleRef,
}: {
  busy: boolean;
  onNew: (event: MouseEvent<HTMLButtonElement>) => void;
  /** The title takes the focus when a "Tentar novamente" leaves the page under it. */
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className={`grid gap-1 ${REGISTRY_LIST_WIDTH}`}>
      <TitleLine
        action={
          <Button
            className={TITLE_CREATE_CLASS}
            data-expense-new=""
            disabled={busy}
            onClick={onNew}
            size="xl"
            type="button"
          >
            <PlusIcon aria-hidden="true" data-icon="inline-start" />
            Nova despesa
          </Button>
        }
      >
        <ScreenTitle
          help={
            <HelpTip about="Despesas">
              Cada despesa conta no mês a que se refere, não no dia do
              pagamento. A despesa recorrente lança aluguel, assinaturas e
              outros custos fixos sozinha.
            </HelpTip>
          }
          ref={titleRef}
          tabIndex={-1}
        >
          Despesas
        </ScreenTitle>
      </TitleLine>
    </header>
  );
}

/** The "Editar" button of the row, or its "…" menu where the row keeps "Editar" inside the menu (below 30 rem the button is not drawn). */
function expenseEditOrigin(id: string): HTMLElement | null {
  const row = document.querySelector(`[data-expense-id="${id}"]`);
  return (
    row?.querySelector<HTMLElement>("[data-expense-edit]") ??
    row?.querySelector<HTMLElement>("[data-expense-menu]") ??
    null
  );
}

function expenseMenuTrigger(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-expense-id="${id}"] [data-expense-menu]`
  );
}

function expenseNewButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-expense-new]");
}

/** The focus fell to the page (what had it left the list): "Nova despesa" takes it. */
function focusNewWhenLost() {
  if (focusIsLost()) {
    expenseNewButton()?.focus();
  }
}

/**
 * The expenses screen, a destination of its own (`/expenses`): online only, every figure comes from the server. Three parts
 * in a segmented list, named in the address (`?ver=`): the expenses of the month, the recurring rules and the
 * categories. Every form is a dialog; the three parts stay mounted, so a filter or a ticked box survives a change of part.
 */
export function ExpensesPage() {
  const { organization, organizationId } = useCurrentOrganization();
  const today = useStoreToday(organization.timezone);
  const [view, selectView] = useExpenseView();
  // the rules are read the first time Recorrentes is in front and kept after that
  const [rulesAsked, setRulesAsked] = useState(view === "recorrentes");
  if (view === "recorrentes" && !rulesAsked) {
    setRulesAsked(true);
  }
  // a link may ask for a month (`?mes=`) or for a new expense (`?nova=1`): read as the screen opens and taken out of
  // the address in place, so a reload opens as the menu does
  const [choices, setChoices] = useState<ExpenseChoices>(() => ({
    categoryId: "",
    chosenMonth: requestedExpenseMonth(window.location.search),
    status: "active",
  }));
  const newAsked = useRef(requestsNewExpense(window.location.search));
  useLayoutEffect(() => {
    replaceAddress(addressWithoutExpenseRequest(window.location.href));
  }, []);
  const filters = useMemo<ExpenseFilters>(
    () => ({
      categoryId: choices.categoryId,
      month: choices.chosenMonth ?? monthOfDay(today),
      status: choices.status,
    }),
    [choices, today]
  );
  const { busy, clearFeedback, feedback, rereadConfirmer, run } =
    useCommandRunner();
  const online = useConnectionOnline();
  const noticeRef = useRef<HTMLDivElement>(null);
  const categories = useExpenseCategories(organizationId);
  const { loadMore, refresh, refreshKeepingPages, state } = useExpenseList(
    organizationId,
    filters
  );
  const reloadCategories = categories.reload;
  // on screen: the rows, or the month read and found empty
  const listShown =
    state.expenses.length > 0 || !(state.isLoading || state.error !== null);
  useConnectionReturn(() => {
    if (state.error !== null && state.expenses.length === 0) {
      refresh();
    }
    if (categories.state.error !== null && !categories.read) {
      reloadCategories();
    }
  });
  const [rulesReadFailed, setRulesReadFailed] = useState(false);
  // the part in front says its own failed read, and its retry reads the categories too
  const partReadFailed =
    (view === "lancamentos" && state.error !== null) ||
    (view === "recorrentes" && rulesReadFailed);
  const categoriesNotice = partReadFailed ? null : categories.state.error;
  // the three notices share the one title: each hook moves the focus only for the retry button of its own notice
  const listFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.error !== null
  );
  const moreFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    state.nextCursor !== null
  );
  const categoriesFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    categoriesNotice !== null
  );
  const rulesTitle = useRef<HTMLHeadingElement | null>(null);
  const listTitle = listFocus.title;
  const moreTitle = moreFocus.title;
  const categoriesTitle = categoriesFocus.title;
  const handleTitle = useCallback(
    (title: HTMLHeadingElement | null) => {
      listTitle.current = title;
      moreTitle.current = title;
      categoriesTitle.current = title;
      rulesTitle.current = title;
    },
    [categoriesTitle, listTitle, moreTitle]
  );
  const checkedTotals = useRef<unknown>(null);
  const { categories: knownCategories, isLoading: categoriesLoading } =
    categories.state;
  const { totalsByCategory } = state;
  // a rename or archive in another tab leaves the local categories behind the split: read them once per answer
  useEffect(() => {
    if (
      !online ||
      categoriesLoading ||
      totalsByCategory === undefined ||
      checkedTotals.current === totalsByCategory ||
      !categoryFieldsDiffer(totalsByCategory, knownCategories)
    ) {
      return;
    }
    checkedTotals.current = totalsByCategory;
    reloadCategories();
  }, [
    categoriesLoading,
    knownCategories,
    online,
    reloadCategories,
    totalsByCategory,
  ]);
  // the row "Lançar de novo" started from: its menu is where that form gives the focus back
  const copiedId = useRef<string | null>(null);
  /** What opened the form, or the button of a new one when its row left the list. */
  const formOrigin = useCallback(
    (next: ExpenseReadModel | "new") => () => {
      if (next !== "new") {
        return expenseEditOrigin(next.id) ?? expenseNewButton();
      }
      const copied = copiedId.current;
      return (copied && expenseMenuTrigger(copied)) || expenseNewButton();
    },
    []
  );
  // a save that took a filter off draws the rows anew: the focus goes back once the read of the new filters ends
  const returnAfterRead = useRef<(() => HTMLElement | null) | null>(null);
  const handleFormOpen = useCallback(() => {
    // another form has its own place to give the focus back to
    returnAfterRead.current = null;
    clearFeedback();
  }, [clearFeedback]);
  const form = useFormDialog<ExpenseReadModel, ExpenseDraft>({
    busy: busy !== null,
    onOpen: handleFormOpen,
    originOf: formOrigin,
  });
  const {
    close: closeForm,
    editing,
    followOwnChange,
    keepsEdit,
    openCopy,
    openForm,
  } = form;
  const { forget: forgetUnanswered, send: sendEdit } = useUnansweredEdits();
  const handleEdit = useCallback(
    (expense: ExpenseReadModel, pressed?: HTMLElement | null) => {
      if (!keepsEdit(expense.id)) {
        forgetUnanswered(expense.id);
      }
      openForm(expense, pressed);
    },
    [forgetUnanswered, keepsEdit, openForm]
  );
  useEffect(() => {
    const origin = returnAfterRead.current;
    if (!origin || state.isLoading) {
      return;
    }
    returnAfterRead.current = null;
    focusLater(() => {
      if (focusIsLost() || document.activeElement === expenseNewButton()) {
        origin()?.focus();
      }
    });
  }, [state]);
  const [categoryTypingHeld, setCategoryTypingHeld] = useState(false);
  const [ruleTypingHeld, setRuleTypingHeld] = useState(false);
  useConnectionNoticeForm(
    listShown ||
      form.open ||
      form.hasDraft ||
      categoryTypingHeld ||
      ruleTypingHeld
  );

  /**
   * A write that may have been saved: the totals of the other screens and the list are read again (the person checks
   * against them), while the runner still holds the busy key, so nothing is sent twice.
   */
  const readAfterDoubt = useCallback(
    (competences: string[]) => async () => {
      markPeriodSummaryStale();
      dropPreviousWindow(organizationId, competences);
      await refreshKeepingPages();
    },
    [organizationId, refreshKeepingPages]
  );

  const handleSave = useCallback(
    async (input: ExpenseInput) => {
      const target = editing;
      const outcome = await run(
        target ? `save:${target.id}` : "create",
        "save",
        async () => {
          if (target) {
            const { nothingChanged } = await sendEdit(target.id, "save", () =>
              orpcClient.expense.update({
                ...input,
                expectedVersion: target.version,
                id: target.id,
                organizationId,
                saleId: target.saleId,
              })
            );
            if (nothingChanged) {
              return NOTHING_CHANGED_TEXT;
            }
          } else {
            await orpcClient.expense.create({ ...input, organizationId });
          }
          return savedMessage(target, input.competenceOn, filters.month);
        },
        undefined,
        readAfterDoubt(
          target
            ? [input.competenceOn, target.competenceOn]
            : [input.competenceOn]
        )
      );
      const confirmReread = rereadConfirmer();
      if (outcome === "failed") {
        return false;
      }
      if (outcome === "ok") {
        markPeriodSummaryStale();
        dropPreviousWindow(
          organizationId,
          target
            ? [input.competenceOn, target.competenceOn]
            : [input.competenceOn]
        );
      }
      closeForm();
      const shown = outcome === "ok" ? filtersShowing(input, filters) : null;
      if (shown) {
        returnAfterRead.current = formOrigin(target ?? "new");
        // the new filters read the list themselves
        setChoices((current) => ({ ...current, ...shown }));
        return true;
      }
      const listRead = await refresh();
      // the dialog may have finished closing before the list was read again: the focus went back to the "Editar" of a
      // row the save took out of the list (another month), and fell to the page with it
      focusLater(focusNewWhenLost);
      if (outcome === "conflict" && (await reloadCategories()) && listRead) {
        confirmReread();
      }
      return outcome === "ok";
    },
    [
      closeForm,
      editing,
      filters,
      formOrigin,
      organizationId,
      readAfterDoubt,
      refresh,
      reloadCategories,
      rereadConfirmer,
      run,
      sendEdit,
    ]
  );

  const handleStatusChange = useCallback(
    async (
      expense: ExpenseReadModel,
      change: StatusChange,
      fromUndo = false
    ) => {
      const input = {
        expectedVersion: expense.version,
        id: expense.id,
        organizationId,
      };
      let doubted = false;
      const outcome = await run(
        `${change}:${expense.id}`,
        change,
        async () => {
          if (change === "void") {
            const result = await orpcClient.expense.void(input);
            const text = voidedMessage(expense);
            return result.changed ? { text, undo: result.expense } : text;
          }
          await orpcClient.expense.restore(input);
          return restoredMessage(expense.competenceOn, filters.month);
        },
        fromUndo ? expense : undefined,
        async () => {
          doubted = true;
          await readAfterDoubt([expense.competenceOn])();
        }
      );
      const confirmReread = rereadConfirmer();
      if (outcome === "ok") {
        followOwnChange(expense);
        markPeriodSummaryStale();
        dropPreviousWindow(organizationId, [expense.competenceOn]);
      }
      if (outcome !== "failed") {
        if (editing?.id === expense.id) {
          closeForm();
        }
        if ((await refresh()) && outcome === "conflict") {
          confirmReread();
        }
      }
      if (outcome === "ok" || fromUndo || doubted) {
        // the button that was pressed left the list with the row (or the read after a doubt took it out), or "Desfazer" was drawn again: the notice takes the focus
        focusLater(() => noticeRef.current?.focus());
      }
    },
    [
      closeForm,
      editing?.id,
      filters.month,
      followOwnChange,
      organizationId,
      readAfterDoubt,
      refresh,
      rereadConfirmer,
      run,
    ]
  );

  const undo = feedback?.undo;
  const handleUndo = useCallback(() => {
    if (undo) {
      handleStatusChange(undo, "restore", true);
    }
  }, [handleStatusChange, undo]);
  const handleVoid = useCallback(
    (expense: ExpenseReadModel) => handleStatusChange(expense, "void"),
    [handleStatusChange]
  );
  const handleRestore = useCallback(
    (expense: ExpenseReadModel) => handleStatusChange(expense, "restore"),
    [handleStatusChange]
  );
  const openNew = useCallback(
    (pressed: HTMLElement | null) => {
      if (view !== "lancamentos") {
        selectView("lancamentos");
      }
      copiedId.current = null;
      openForm("new", pressed);
    },
    [openForm, selectView, view]
  );
  const handleNew = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => openNew(event.currentTarget),
    [openNew]
  );
  const canCreate = hasCapabilityForRole(organization.role, "expense:create");
  // once: the address has lost `nova` by now, and a later render must not open the form again
  useLayoutEffect(() => {
    if (!newAsked.current) {
      return;
    }
    newAsked.current = false;
    if (canCreate) {
      openNew(null);
    }
  }, [canCreate, openNew]);
  const handleRepeat = useCallback(
    (expense: ExpenseReadModel) => {
      copiedId.current = expense.id;
      openCopy(expense, expenseMenuTrigger(expense.id));
    },
    [openCopy]
  );
  const handleMonth = useCallback(
    (month: string) =>
      setChoices((current) => ({ ...current, chosenMonth: month })),
    []
  );
  const handleFilters = useCallback(
    (next: Pick<ExpenseFilters, "categoryId" | "status">) =>
      setChoices((current) => ({
        ...current,
        categoryId: next.categoryId,
        status: next.status,
      })),
    []
  );
  const handlePickCategory = useCallback((categoryId: string) => {
    setChoices((current) => ({ ...current, categoryId }));
    // the block leaves the screen with the filter, and the button that had the focus with it
    focusFilterAfterClear();
  }, []);
  const handleClearFilters = useCallback(() => {
    setChoices((current) => ({ ...current, categoryId: "" }));
    focusFilterAfterClear();
  }, []);

  // The server generates the occurrences that fell due when the list is read,
  // so a changed rule means the list (and the month total) must be read again.
  const handleRulesChanged = useCallback(async () => {
    // a rule that starts in a past month writes expenses of days the home keeps: which ones, the page does not know
    invalidatePreviousWindow(browserStorage(), organizationId, null);
    await Promise.all([refresh(), reloadCategories()]);
    // after the list: the occurrences are generated by that read, and the result adds them up
    markPeriodSummaryStale();
  }, [organizationId, refresh, reloadCategories]);

  const upsertCategories = categories.upsert;
  // the rows and the split by category keep the name the server sent with them, so a rename or an archive reads the
  // pages on screen again without going back to the first one. A new category has no expense, so nothing is read.
  const handleCategoryUpsert = useCallback(
    (category: ExpenseCategoryReadModel, change: CategoryChange) => {
      upsertCategories(category);
      if (change === "update") {
        refreshKeepingPages();
      }
    },
    [refreshKeepingPages, upsertCategories]
  );

  // The categories come first, so the rows still carry the old name while they are in: marking the current split as
  // checked keeps the effect above from reading the categories a third time in that gap.
  const readAfterCategoryDoubt = useCallback(async () => {
    checkedTotals.current = totalsByCategory;
    await reloadCategories();
    await refreshKeepingPages();
  }, [refreshKeepingPages, reloadCategories, totalsByCategory]);

  const categoriesFailed = categories.state.error !== null;
  const retryFailedCategories = useCallback(() => {
    if (categoriesFailed) {
      reloadCategories();
    }
  }, [categoriesFailed, reloadCategories]);
  const handleRetry = useCallback(() => {
    refresh();
    retryFailedCategories();
  }, [refresh, retryFailedCategories]);
  const handleCategoriesRetry = useCallback(() => {
    reloadCategories();
  }, [reloadCategories]);

  const isSaving = busy === "create" || (busy?.startsWith("save:") ?? false);

  return (
    <div className="grid gap-4">
      <Heading busy={busy !== null} onNew={handleNew} titleRef={handleTitle} />
      {categoriesNotice ? (
        <LoadError
          busy={categories.state.isLoading}
          message={categoriesNotice}
          onBlur={categoriesFocus.onBlur}
          onFocus={categoriesFocus.onFocus}
          onRetry={handleCategoriesRetry}
        />
      ) : null}
      <SectionTabs
        className="min-w-0 gap-4"
        label="Lançamentos, recorrentes e categorias"
        listClassName={REGISTRY_LIST_WIDTH}
        onValueChange={selectView}
        tabs={EXPENSE_VIEWS}
        value={view}
      >
        <SectionTabContent
          className="grid gap-4"
          keepMounted
          value="lancamentos"
        >
          {/* the month, "Filtrar" and its pills share the line: the list and its first expense come in the first screen */}
          <ExpenseFiltersBar
            categories={categories.state.categories}
            filters={filters}
            leading={
              <MonthPicker
                className="[&>label]:sr-only"
                currentMonth={monthOfDay(today)}
                id="expense-month"
                label="Mês das despesas"
                month={filters.month}
                onChange={handleMonth}
              />
            }
            onChange={handleFilters}
          />
          {/* while the form is open it covers the screen: what the commands say is said inside it */}
          {form.open || !feedback ? null : (
            <ResultAlert
              className={REGISTRY_LIST_WIDTH}
              onUndo={undo ? handleUndo : undefined}
              ref={noticeRef}
              tone={feedback.kind}
              undoDisabled={busy !== null || !online}
              undoReasonId={connectionControlProps(online)["aria-describedby"]}
            >
              {feedback.text}
            </ResultAlert>
          )}
          <FormDialogFrame form={form}>
            <ExpenseForm
              categories={categories.state.categories}
              disabled={busy !== null}
              editing={editing}
              feedback={feedback?.kind === "error" ? feedback : null}
              key={form.formKey}
              keptDraft={form.keptDraft}
              onCancel={closeForm}
              onDraftChange={form.onDraftChange}
              onSave={handleSave}
              repeatOf={form.copyOf}
              saving={isSaving}
              today={today}
            />
          </FormDialogFrame>
          <ExpenseByCategory
            categories={categories.state.categories}
            categoriesLoading={categories.state.isLoading}
            filters={filters}
            onPick={handlePickCategory}
            organizationId={organizationId}
            state={state}
          />
          <ExpenseList
            busyKey={busy}
            filters={filters}
            onClearFilters={handleClearFilters}
            onEdit={handleEdit}
            onLoadMore={loadMore}
            onRepeat={handleRepeat}
            onRestore={handleRestore}
            onRetry={handleRetry}
            onVoid={handleVoid}
            loadMoreFocus={moreFocus}
            retryFocus={listFocus}
            state={state}
          />
        </SectionTabContent>

        <SectionTabContent keepMounted value="recorrentes">
          <ExpenseRulesPanel
            categories={categories.state.categories}
            enabled={rulesAsked}
            onChanged={handleRulesChanged}
            onReadFailedChange={setRulesReadFailed}
            onRetry={retryFailedCategories}
            onTypingHeld={setRuleTypingHeld}
            organizationId={organizationId}
            titleRef={rulesTitle}
            today={today}
          />
        </SectionTabContent>

        <SectionTabContent keepMounted value="categorias">
          <ExpenseCategoriesPanel
            onReadAfterChange={readAfterCategoryDoubt}
            onReload={reloadCategories}
            onTypingHeld={setCategoryTypingHeld}
            onUpsert={handleCategoryUpsert}
            organizationId={organizationId}
            state={categories.state}
          />
        </SectionTabContent>
      </SectionTabs>
    </div>
  );
}
