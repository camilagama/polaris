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
import {
  type CategoryDraft,
  ExpenseCategoryForm,
} from "./expense-category-form";
import { ListNote } from "./expense-fields";
import { type ExpenseGroupKey, groupCategories } from "./expense-model";
import { focusNoticeIfFocusLost } from "./notice-focus";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";
import type { ExpenseCategoriesState } from "./use-expense-categories";
import { FormDialogFrame } from "./form-dialog-frame";
import { categoryFormOrigin, useFormDialog } from "./use-form-dialog";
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

function useCategoryCommands({
  onReadAfterChange,
  onReload,
  onUpsert,
  organizationId,
}: Omit<ExpenseCategoriesPanelProps, "state">) {
  const { busy, clearFeedback, feedback, rereadConfirmer, run } =
    useCommandRunner();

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
    async (outcome: CommandOutcome) => {
      const confirmReread = rereadConfirmer();
      if (outcome === "conflict" && (await onReload())) {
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
    async (category: ExpenseCategoryReadModel, name: string) =>
      settle(
        await run(
          `rename:${category.id}`,
          "category-rename",
          async () => {
            const result = await orpcClient.expense.renameCategory({
              expectedVersion: category.version,
              id: category.id,
              name,
              organizationId,
            });
            onUpsert(result.category, "update");
            return `Categoria “${result.category.name}” renomeada.`;
          },
          undefined,
          readAfterDoubt("update")
        )
      ),
    [onUpsert, organizationId, readAfterDoubt, run, settle]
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
            onUpsert(result.category, "update");
            return `Categoria “${result.category.name}” ${archiving ? "arquivada" : "restaurada"}.`;
          },
          undefined,
          readAfterDoubt("update")
        )
      );
    },
    [onUpsert, organizationId, readAfterDoubt, run, settle]
  );

  return { busy, clearFeedback, create, feedback, rename, toggle };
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
  const { busy, clearFeedback, create, feedback, rename, toggle } =
    useCategoryCommands({
      onReadAfterChange,
      onReload,
      onUpsert,
      organizationId,
    });
  const form = useFormDialog<ExpenseCategoryReadModel, CategoryDraft>({
    busy: busy !== null,
    onOpen: clearFeedback,
    originOf: categoryFormOrigin,
  });
  const { close: closeForm, editing, openForm } = form;
  const typingHeld = form.open || form.hasDraft;
  useEffect(() => {
    onTypingHeld?.(typingHeld);
  }, [onTypingHeld, typingHeld]);
  const handleNew = useCallback(() => openForm("new"), [openForm]);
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
  // form stays open with what was typed and the message inside, as the row's own form did; renaming again goes with
  // the version just read
  const handleSave = useCallback(
    async (draft: CategoryDraft) => {
      const current =
        editing &&
        (state.categories.find((category) => category.id === editing.id) ??
          editing);
      const outcome = current
        ? await rename(current, draft.name)
        : await create(draft.group, draft.name);
      if (outcome === "ok") {
        // a new category is born active: seen from "Arquivadas", it would not be on the list
        if (!current) {
          setView("active");
        }
        closeForm();
      }
    },
    [closeForm, create, editing, rename, state.categories]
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
                onRename={openForm}
                onToggle={handleToggle}
              />
            ))}
          </ListBlock>
        ))}
      </div>
    </div>
  );
}
