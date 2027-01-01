import type { CategoryReadModel } from "@polaris/contracts";
import TagIcon from "lucide-react/dist/esm/icons/tag";
import { useCallback } from "react";
import { formatInstantDay } from "@/lib/format";
import { Badge } from "@/ui/badge";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { InlineConfirm } from "@/ui/inline-confirm";
import { ListBlock } from "@/ui/list-block";
import { RowMenu } from "@/ui/row-menu";
import { CategoryRowSkeleton } from "@/ui/skeleton";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import {
  type CategoryListStatus,
  EMPTY_TEXT,
  STATUS_LABELS,
} from "./categories-model";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";

const BADGE_VARIANT = {
  archived: "secondary",
  deleted: "destructive",
} as const;

/** What a row is doing besides showing the category: asking again before a removal. */
export type RowMode = "delete" | null;

interface RowActions {
  onArchive: (category: CategoryReadModel) => void;
  onDelete: (category: CategoryReadModel) => void;
  onDeleteCancel: () => void;
  onDeleteStart: (category: CategoryReadModel) => void;
  onRenameStart: (category: CategoryReadModel) => void;
  onRestore: (category: CategoryReadModel) => void;
}

interface CategoryMenuProps {
  category: CategoryReadModel;
  onArchive: RowActions["onArchive"];
  onDeleteStart: RowActions["onDeleteStart"];
  onRenameStart: RowActions["onRenameStart"];
  onRestore: RowActions["onRestore"];
  online: boolean;
  pending: boolean;
}

/** The actions of one category (an archived one is restored instead of archived). */
function CategoryMenu({
  category,
  onArchive,
  onDeleteStart,
  onRenameStart,
  onRestore,
  online,
  pending,
}: CategoryMenuProps) {
  const handleRename = useCallback(
    () => onRenameStart(category),
    [category, onRenameStart]
  );
  const handleArchive = useCallback(
    () => onArchive(category),
    [category, onArchive]
  );
  const handleRestore = useCallback(
    () => onRestore(category),
    [category, onRestore]
  );
  const handleDelete = useCallback(
    () => onDeleteStart(category),
    [category, onDeleteStart]
  );
  return (
    <RowMenu
      disabled={pending}
      label={`Mais ações para ${category.name}`}
      triggerProps={{ "data-category-menu": "" }}
    >
      <DropdownMenuItem onClick={handleRename}>Renomear</DropdownMenuItem>
      {category.status === "active" ? (
        <DropdownMenuItem
          {...connectionControlProps(online)}
          onClick={handleArchive}
        >
          Arquivar
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem
          {...connectionControlProps(online)}
          onClick={handleRestore}
        >
          Restaurar
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={handleDelete} variant="destructive">
        Excluir…
      </DropdownMenuItem>
    </RowMenu>
  );
}

interface DeleteConfirmProps {
  category: CategoryReadModel;
  focusOnMount: boolean;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: (category: CategoryReadModel) => void;
  online: boolean;
}

/** Deleting is the one action with no way back: it asks again, in the row, and says what stays. */
function DeleteConfirm({
  category,
  focusOnMount,
  isPending,
  onCancel,
  onConfirm,
  online,
}: DeleteConfirmProps) {
  const handleConfirm = useCallback(() => {
    if (online) {
      onConfirm(category);
    }
  }, [category, online, onConfirm]);
  const opener = useCallback(
    () =>
      document.querySelector<HTMLElement>(
        `[data-category-id="${category.id}"] [data-category-menu]`
      ),
    [category.id]
  );
  return (
    <InlineConfirm
      action="exclusão"
      busy={isPending}
      className="w-full"
      confirmLabel="Excluir categoria"
      confirmProps={connectionControlProps(online)}
      focusOnMount={focusOnMount}
      keepLabel="Manter categoria"
      object={category.name}
      onConfirm={handleConfirm}
      onKeep={onCancel}
      opener={opener}
    >
      Excluir <strong className={NAME_CLASS}>“{category.name}”</strong>? Ela
      some da lista e não pode ser restaurada. O histórico de vendas continua
      igual.
    </InlineConfirm>
  );
}

interface CategoryRowProps extends RowActions {
  category: CategoryReadModel;
  focusDeleteConfirm: boolean;
  mode: RowMode;
  online: boolean;
  pendingAction: string | null;
}

function CategoryRow({
  category,
  focusDeleteConfirm,
  mode,
  online,
  pendingAction,
  ...actions
}: CategoryRowProps) {
  const pending = pendingAction?.includes(category.id) ?? false;
  if (mode === "delete") {
    return (
      <ListBlock.Row data-category-id={category.id}>
        <DeleteConfirm
          category={category}
          focusOnMount={focusDeleteConfirm}
          isPending={pending}
          onCancel={actions.onDeleteCancel}
          onConfirm={actions.onDelete}
          online={online}
        />
      </ListBlock.Row>
    );
  }
  return (
    <ListBlock.Row data-category-id={category.id}>
      <div className="grid min-w-0 flex-1 gap-1">
        <p className={NAME_CLASS}>{category.name}</p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {category.status === "active" ? (
            <span className="sr-only">{STATUS_LABELS.active}</span>
          ) : (
            <Badge variant={BADGE_VARIANT[category.status]}>
              {STATUS_LABELS[category.status]}
            </Badge>
          )}
          <span className={SUPPORT_CLASS}>
            Atualizada em {formatInstantDay(category.updatedAt)}
          </span>
        </div>
        {category.status === "deleted" ? (
          <p className={SUPPORT_CLASS}>
            Histórico preservado; não pode ser restaurada.
          </p>
        ) : null}
        {pending ? (
          <p className={SUPPORT_CLASS} role="status">
            Atualizando…
          </p>
        ) : null}
      </div>
      {category.status === "deleted" ? null : (
        <CategoryMenu
          category={category}
          onArchive={actions.onArchive}
          onDeleteStart={actions.onDeleteStart}
          onRenameStart={actions.onRenameStart}
          onRestore={actions.onRestore}
          online={online}
          pending={pending}
        />
      )}
    </ListBlock.Row>
  );
}

const CATEGORY_LIST_TITLE = "Categorias cadastradas";

interface CategoryListProps extends RowActions {
  categories: CategoryReadModel[];
  /** Whether the delete box takes the focus when drawn: only the one the person has just asked for. */
  focusDeleteConfirm?: boolean;
  isLoading: boolean;
  online: boolean;
  /** The commands in flight, `action:id` (or "create"), space separated; a row waits while its id is in one. */
  pendingAction: string | null;
  pendingDeleteId: string | null;
  status: CategoryListStatus;
}

export function CategoryList({
  categories,
  focusDeleteConfirm = true,
  isLoading,
  online,
  pendingAction,
  pendingDeleteId,
  status,
  ...actions
}: CategoryListProps) {
  if (isLoading) {
    return (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count=""
        skeleton={<CategoryRowSkeleton stateBadge={status !== "active"} />}
        state="loading"
        title={CATEGORY_LIST_TITLE}
      />
    );
  }
  if (categories.length === 0) {
    return <EmptyState afterRead icon={TagIcon} {...EMPTY_TEXT[status]} />;
  }
  const modeOf = (id: string): RowMode =>
    pendingDeleteId === id ? "delete" : null;
  return (
    <ListBlock
      className={REGISTRY_LIST_WIDTH}
      state="rows"
      title={CATEGORY_LIST_TITLE}
    >
      {categories.map((category) => (
        <CategoryRow
          {...actions}
          category={category}
          focusDeleteConfirm={focusDeleteConfirm}
          key={category.id}
          mode={modeOf(category.id)}
          online={online}
          pendingAction={pendingAction}
        />
      ))}
    </ListBlock>
  );
}
