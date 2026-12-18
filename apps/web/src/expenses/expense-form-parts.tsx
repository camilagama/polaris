import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import type { ReactNode } from "react";
import { Button } from "@/ui/button";
import { DialogFooter } from "@/ui/dialog";
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";

/**
 * Active categories only; the one the edited item already has stays selectable even when it was
 * archived since.
 */
export function selectableCategories(
  categories: readonly ExpenseCategoryReadModel[],
  keptCategoryId: string | undefined
): ExpenseCategoryReadModel[] {
  return categories.filter(
    (category) => category.status === "active" || category.id === keptCategoryId
  );
}

/** The connection reason and the Cancel/submit pair that close the expense and rule form dialogs. */
export function ExpenseFormFooter({
  online,
  disabled,
  onCancel,
  children,
}: {
  online: boolean;
  disabled: boolean;
  onCancel: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <ConnectionRequiredDialogNotice online={online} />
      <DialogFooter>
        <Button
          disabled={disabled}
          onClick={onCancel}
          size="xl"
          type="button"
          variant="outline"
        >
          Cancelar
        </Button>
        <Button
          {...connectionControlProps(online, connectionDialogReasonId)}
          className="h-auto min-h-ctl-xl whitespace-normal"
          disabled={disabled}
          size="xl"
          type="submit"
        >
          {children}
        </Button>
      </DialogFooter>
    </>
  );
}
