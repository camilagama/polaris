import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { ListBlock } from "@/ui/list-block";
import { RowMenu } from "@/ui/row-menu";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { MenuRowSkeleton } from "@/ui/skeleton";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import {
  browserConnection,
  useConnectionOnline,
} from "../lib/browser-connection";
import { orpcClient } from "../lib/orpc";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { useEditVersion } from "../lib/use-edit-version";
import {
  type CategoryDraft,
  ExpenseCategoryForm,
} from "./expense-category-form";
import { isWriteInDoubt } from "./expense-errors";
import { ListNote } from "./expense-fields";
import { type ExpenseGroupKey, groupCategories } from "./expense-model";
import { focusNoticeIfFocusLost } from "./notice-focus";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";
import type { ExpenseCategoriesState } from "./use-expense-categories";
import { FormDialogFrame } from "./form-dialog-frame";
import { categoryFormOrigin, useFormDialog } from "./use-form-dialog";
import { useUnansweredEdits } from "./use-unanswered-edits";
import { ResultAlert } from "@/ui/result-notice";

type CategoryView = "active" | "archived";

const VIEW_OPTIONS: ReadonlyArray<readonly [CategoryView, string]> = [
  ["active", "Ativas"],
  ["archived", "Arquivadas"],
];

function emptyCategoriesText(view: CategoryView): string {
  return view === "archived"
    ? "Nenhuma categoria arquivada."
    : "Todas as categorias estão arquivadas.";
}

export type CategoryChange = "create" | "update";

interface ExpenseCategoriesPanelProps {
  onReadAfterChange?: (() => Promise<void>) | undefined;
  onReload: () => Promise<boolean>;
  /** Whether the form of this part is open or keeps something typed, for the sentence of the offline strip. */
  onTypingHeld?: ((held: boolean) => void) | undefined;
  onUpsert: (
    category: ExpenseCategoryReadModel,
    change: CategoryChange
  ) => void;
  organizationId: string;
  state: ExpenseCategoriesState;
}

interface CategoryRowProps {
  busyKey: string | null;
  category: ExpenseCategoryReadModel;
  onRename: (category: ExpenseCategoryReadModel) => void;
  onToggle: (category: ExpenseCategoryReadModel) => void;
}

function CategoryRow({
  busyKey,
  category,
  onRename,
  onToggle,
}: CategoryRowProps) {
  const isBusy = busyKey !== null;
  const archived = category.status === "archived";
  const online = useConnectionOnline();
  const handleRename = useCallback(
    () => onRename(category),
    [category, onRename]
  );
  const handleToggle = useCallback(() => {
    if (online) {
      onToggle(category);
    }
  }, [category, online, onToggle]);

  return (
    <ListBlock.Row className="w-0 min-w-full" data-category-id={category.id}>
      <span className="flex min-w-0 flex-[1_1_10rem] flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
        {category.name}
        {archived ? <Badge variant="secondary">Arquivada</Badge> : null}
      </span>
      <RowMenu
        disabled={isBusy}
        label={`Mais ações para ${category.name}`}
        triggerProps={{ "data-category-menu": "" }}
      >
        <DropdownMenuItem
          aria-label={`Renomear categoria ${category.name}`}
          data-category-rename=""
          onClick={handleRename}
        >
          Renomear
        </DropdownMenuItem>
        <DropdownMenuItem
          {...connectionControlProps(online)}
          aria-label={`${archived ? "Restaurar" : "Arquivar"} categoria ${category.name}`}
          closeOnClick={online}
          onClick={handleToggle}
        >
          {archived ? "Restaurar" : "Arquivar"}
        </DropdownMenuItem>
      </RowMenu>
    </ListBlock.Row>
  );
}

const LOADING_TITLE = "Categorias de despesa";

/** The first section of an account with the factory categories (Comercial: Marketing, Comissões, Entrega, Embalagem): the rows the skeleton reserves, since the sections below only grow downwards. */
const FIRST_SECTION_ROWS = 4;

/** What a rename writes of a category. */
function categoryContent(category: ExpenseCategoryReadModel): string {
  return category.name;
}

/** Gives the rows as the next commit has them: what a read that has just ended brought only gets here on a later render. */
function useRowsAfterCommit(rows: ExpenseCategoryReadModel[]) {
  const [waiting, setWaiting] = useState<
    ((committed: ExpenseCategoryReadModel[]) => void)[]
  >([]);
  useEffect(() => {
    for (const resolve of waiting) {
      resolve(rows);
    }
  }, [rows, waiting]);
  return useCallback(
    () =>
      new Promise<ExpenseCategoryReadModel[]>((resolve) => {
        setWaiting((current) => [...current, resolve]);
      }),
    []
  );
}

function useCategoryCommands({
  onReadAfterChange,
  onReload,
  onUpsert,
  organizationId,
  state,
}: ExpenseCategoriesPanelProps) {
  const { busy, clearFeedback, feedback, rereadConfirmer, run } =
    useCommandRunner();
  const { followOwnChange, keepUnconfirmed, start, takeReread, versionToSend } =
    useEditVersion(categoryContent);
  const rowsAfterCommit = useRowsAfterCommit(state.categories);
  const { forget: forgetUnanswered, send: sendEdit } = useUnansweredEdits();
  // a refused rename whose reread lands after the form opened anew says nothing to that form
  const openings = useRef(0);
  const startEdit = useCallback(
    (category: ExpenseCategoryReadModel) => {
      openings.current += 1;
      start(category);
      forgetUnanswered(category.id);
    },
    [forgetUnanswered, start]
  );

  const readAfterDoubt = useCallback(
    (change: CategoryChange) => async () => {
      if (change === "update" && onReadAfterChange) {
        await onReadAfterChange();
        return;
      }
      await onReload();
    },
    [onReadAfterChange, onReload]
  );

  const settle = useCallback(
    async (outcome: CommandOutcome, onReread?: () => Promise<void>) => {
      const confirmReread = rereadConfirmer();
      if (outcome === "conflict" && (await onReload())) {
        await onReread?.();
        confirmReread();
      }
      return outcome;
    },
    [onReload, rereadConfirmer]
  );

  const create = useCallback(
    async (group: ExpenseGroupKey, name: string) =>
      settle(
        await run(
          "create",
          "category-create",
          async () => {
            const created = await orpcClient.expense.createCategory({
              group,
              name,
              organizationId,
            });
            onUpsert(created, "create");
            return `Categoria “${created.name}” adicionada.`;
          },
          undefined,
          readAfterDoubt("create")
        )
      ),
    [onUpsert, organizationId, readAfterDoubt, run, settle]
  );

  const rename = useCallback(
    async (category: ExpenseCategoryReadModel, name: string) => {
      const opening = openings.current;
      const readRows = async () => {
        await onReload();
        return await rowsAfterCommit();
      };
      return settle(
        await run(
          `rename:${category.id}`,
          "category-rename",
          async () => {
            const expectedVersion = await versionToSend(category, readRows);
            try {
              const { answer, nothingChanged } = await sendEdit(
                category.id,
                "category-rename",
                () =>
                  orpcClient.expense.renameCategory({
                    expectedVersion,
                    id: category.id,
                    name,
                    organizationId,
                  })
              );
              onUpsert(answer.category, "update");
              return nothingChanged
                ? NOTHING_CHANGED_TEXT
                : `Categoria “${answer.category.name}” renomeada.`;
            } catch (error) {
              if (isWriteInDoubt(error, "category-rename")) {
                keepUnconfirmed(category, name.trim());
              }
              throw error;
            }
          },
          undefined,
          readAfterDoubt("update")
        ),
        async () => {
          const rows = await rowsAfterCommit();
          if (opening === openings.current) {
            takeReread(category, rows);
          }
        }
      );
    },
    [
      keepUnconfirmed,
      onReload,
      onUpsert,
      organizationId,
      readAfterDoubt,
      rowsAfterCommit,
      run,
      sendEdit,
      settle,
      takeReread,
      versionToSend,
    ]
  );

  const toggle = useCallback(
    async (category: ExpenseCategoryReadModel) => {
      const archiving = category.status === "active";
      const input = {
        expectedVersion: category.version,
        id: category.id,
        organizationId,
      };
      await settle(
        await run(
          `toggle:${category.id}`,
          archiving ? "category-archive" : "category-restore",
          async () => {
            const result = archiving
              ? await orpcClient.expense.archiveCategory(input)
              : await orpcClient.expense.restoreCategory(input);
            followOwnChange(result.category);
            onUpsert(result.category, "update");
            return `Categoria “${result.category.name}” ${archiving ? "arquivada" : "restaurada"}.`;
          },
          undefined,
          readAfterDoubt("update")
        )
      );
    },
    [followOwnChange, onUpsert, organizationId, readAfterDoubt, run, settle]
  );

  return {
    busy,
    clearFeedback,
    create,
    feedback,
    rename,
    startEdit,
    toggle,
  };
}

/** The Categorias part of the Despesas tab: the categories of the organization, by group. */
export function ExpenseCategoriesPanel({
  onReadAfterChange,
  onReload,
  onTypingHeld,
  onUpsert,
  organizationId,
  state,
}: ExpenseCategoriesPanelProps) {
  const [view, setView] = useState<CategoryView>("active");
  const { busy, clearFeedback, create, feedback, rename, startEdit, toggle } =
    useCategoryCommands({
      onReadAfterChange,
      onReload,
      onUpsert,
      organizationId,
      state,
    });
  const form = useFormDialog<ExpenseCategoryReadModel, CategoryDraft>({
    busy: busy !== null,
    onOpen: clearFeedback,
    originOf: categoryFormOrigin,
  });
  const { close: closeForm, editing, keepsEdit, openForm } = form;
  const typingHeld = form.open || form.hasDraft;
  useEffect(() => {
    onTypingHeld?.(typingHeld);
  }, [onTypingHeld, typingHeld]);
  const handleNew = useCallback(() => openForm("new"), [openForm]);
  // what was typed and kept still goes with the version of the opening it was typed on
  const handleRename = useCallback(
    (category: ExpenseCategoryReadModel) => {
      if (!keepsEdit(category.id)) {
        startEdit(category);
      }
      openForm(category);
    },
    [keepsEdit, openForm, startEdit]
  );
  const noticeRef = useRef<HTMLDivElement>(null);
  const handleToggle = useCallback(
    async (category: ExpenseCategoryReadModel) => {
      if (!browserConnection.isOnline()) {
        return;
      }
      await toggle(category);
      focusNoticeIfFocusLost(noticeRef, `[data-category-id="${category.id}"]`);
    },
    [toggle]
  );
  // a name already used comes back as a conflict, as a version changed elsewhere: the list is read again and the
  // form stays open with what was typed and the message inside; only then does renaming again go with the version read
  const handleSave = useCallback(
    async (draft: CategoryDraft) => {
      const outcome = editing
        ? await rename(editing, draft.name)
        : await create(draft.group, draft.name);
      if (outcome === "ok") {
        // a new category is born active: seen from "Arquivadas", it would not be on the list
        if (!editing) {
          setView("active");
        }
        closeForm();
      }
    },
    [closeForm, create, editing, rename]
  );
  const sections = useMemo(
    () =>
      groupCategories(
        state.categories.filter((category) => category.status === view)
      ),
    [state.categories, view]
  );

  return (
    <div
      className={`flex min-w-0 flex-col gap-3 md:gap-4 ${REGISTRY_LIST_WIDTH}`}
    >
      {/* while the form is open it covers this part of the screen: what the commands say is said inside it */}
      {form.open || !feedback ? null : (
        <ResultAlert ref={noticeRef} tone={feedback.kind}>
          {feedback.text}
        </ResultAlert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SegmentedFilter
          disabled={busy !== null}
          label="Estado das categorias"
          onSelect={setView}
          options={VIEW_OPTIONS}
          value={view}
        />
        <Button
          data-category-new=""
          disabled={busy !== null}
          onClick={handleNew}
          type="button"
          variant="outline"
        >
          <PlusIcon aria-hidden="true" data-icon="inline-start" />
          Nova categoria
        </Button>
      </div>
      <FormDialogFrame form={form}>
        <ExpenseCategoryForm
          editing={editing}
          feedback={feedback?.kind === "error" ? feedback : null}
          key={form.formKey}
          keptDraft={form.keptDraft}
          onCancel={closeForm}
          onDraftChange={form.onDraftChange}
          onSave={handleSave}
          saving={busy !== null}
        />
      </FormDialogFrame>
      <div aria-busy={state.isLoading} className="grid gap-4">
        {state.isLoading && state.categories.length === 0 ? (
          <ListBlock
            skeleton={<MenuRowSkeleton />}
            skeletonRows={FIRST_SECTION_ROWS}
            state="loading"
            title={LOADING_TITLE}
          />
        ) : null}
        {!state.isLoading &&
        sections.length === 0 &&
        state.categories.length > 0 ? (
          <ListNote>{emptyCategoriesText(view)}</ListNote>
        ) : null}
        {sections.map((section) => (
          <ListBlock
            id={`expense-group-${section.key}`}
            key={section.key}
            state="rows"
            title={
              <span className="[overflow-wrap:anywhere]">{section.label}</span>
            }
          >
            {section.items.map((category) => (
              <CategoryRow
                busyKey={busy}
                category={category}
                key={category.id}
                onRename={handleRename}
                onToggle={handleToggle}
              />
            ))}
          </ListBlock>
        ))}
      </div>
    </div>
  );
}
