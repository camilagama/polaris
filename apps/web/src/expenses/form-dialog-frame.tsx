import type { ReactNode } from "react";
import { Dialog, DialogContent } from "@/ui/dialog";
import type { useFormDialog } from "./use-form-dialog";

/** The dialog that holds a form opened by `useFormDialog`: a click outside never closes it, so what was typed is not lost by a stray touch. */
export function FormDialogFrame({
  children,
  form,
}: {
  children: ReactNode;
  form: Pick<ReturnType<typeof useFormDialog>, "dialog" | "finalFocus">;
}) {
  return (
    <Dialog disablePointerDismissal {...form.dialog}>
      <DialogContent finalFocus={form.finalFocus} layout="form">
        {children}
      </DialogContent>
    </Dialog>
  );
}
