import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Dialog, DialogContent } from "@/ui/dialog";
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { ListBlock } from "@/ui/list-block";
import { RowMenu } from "@/ui/row-menu";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { Skeleton } from "@/ui/skeleton";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { orpcClient } from "../lib/orpc";
import {
  type CategoryDraft,
  ExpenseCategoryForm,
} from "./expense-category-form";
import { ListNote } from "./expense-fields";
import { type ExpenseGroupKey, groupCategories } from "./expense-model";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";
import type { ExpenseCategoriesState } from "./use-expense-categories";
import { useFormDialog } from "./use-form-dialog";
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
  onReload: () => Promise<void>;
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

/** The shape of a row while the categories load: the name, and the "…" menu at its end. */
function CategoryRowShape() {
  return (
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-3.5 w-1/3" />
      <Skeleton className="size-8" />
    </div>
  );
}

function useCategoryCommands({
  onReload,
  onUpsert,
  organizationId,
}: Omit<ExpenseCategoriesPanelProps, "state">) {
  const { busy, clearFeedback, feedback, run } = useCommandRunner();

  const settle = useCallback(
    async (outcome: CommandOutcome) => {
      if (outcome === "conflict") {
        await onReload();
      }
      return outcome;
    },
    [onReload]
  );

  const create = useCallback(
    async (group: ExpenseGroupKey, name: string) =>
      settle(
        await run("create", "category-create", async () => {
          const created = await orpcClient.expense.createCategory({
            group,
            name,
            organizationId,
          });
          onUpsert(created, "create");
          return `Categoria “${created.name}” adicionada.`;
        })
      ),
    [onUpsert, organizationId, run, settle]
  );

  const rename = useCallback(
    async (category: ExpenseCategoryReadModel, name: string) =>
      settle(
        await run(`rename:${category.id}`, "category-rename", async () => {
          const result = await orpcClient.expense.renameCategory({
            expectedVersion: category.version,
            id: category.id,
            name,
            organizationId,
          });
          onUpsert(result.category, "update");
          return `Categoria “${result.category.name}” renomeada.`;
        })
      ),
    [onUpsert, organizationId, run, settle]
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
          }
        )
      );
    },
    [onUpsert, organizationId, run, settle]
  );

  return { busy, clearFeedback, create, feedback, rename, toggle };
}

/** What opened the form (or, when its row left the list, the button of a new one): "Nova categoria" or the "…" menu of the category. */
function categoryFormOrigin(next: ExpenseCategoryReadModel | "new") {
  return next === "new"
    ? () => document.querySelector<HTMLElement>("[data-category-new]")
    : () =>
        document.querySelector<HTMLElement>(
          `[data-category-id="${next.id}"] [data-category-menu]`
        ) ?? document.querySelector<HTMLElement>("[data-category-new]");
}

/** The Categorias part of the Despesas tab: the categories of the organization, by group. */
export function ExpenseCategoriesPanel({
  onReload,
  onUpsert,
  organizationId,
  state,
}: ExpenseCategoriesPanelProps) {
  const [view, setView] = useState<CategoryView>("active");
  const { busy, clearFeedback, create, feedback, rename, toggle } =
    useCategoryCommands({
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
  const handleNew = useCallback(() => openForm("new"), [openForm]);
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
    <div className="flex min-w-0 flex-col gap-3 md:gap-4">
      {/* while the form is open it covers this part of the screen: what the commands say is said inside it */}
      {form.open || !feedback ? null : (
        <ResultAlert tone={feedback.kind}>{feedback.text}</ResultAlert>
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
      <Dialog disablePointerDismissal {...form.dialog}>
        <DialogContent finalFocus={form.finalFocus} layout="form">
          <ExpenseCategoryForm
            disabled={busy !== null}
            editing={editing}
            feedback={feedback?.kind === "error" ? feedback : null}
            key={form.formKey}
            keptDraft={form.keptDraft}
            onCancel={closeForm}
            onDraftChange={form.onDraftChange}
            onSave={handleSave}
          />
        </DialogContent>
      </Dialog>
      <div aria-busy={state.isLoading} className="grid gap-4">
        {state.isLoading && state.categories.length === 0 ? (
          <ListBlock
            skeleton={<CategoryRowShape />}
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
                onToggle={toggle}
              />
            ))}
          </ListBlock>
        ))}
      </div>
    </div>
  );
}
