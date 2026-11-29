import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { Ref } from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import type { SaleNotice } from "./sale-cancellation-model";

/**
 * The live region of the result of a return or a cancellation. It is always in the tree, so the screen reader has
 * the region before the notice arrives and announces what is put into it. Empty it leaves the grid flow
 * (`absolute`: no gap row) instead of `display: none`, which would take it out of the accessibility tree.
 */
export function SaleNoticeRegion({
  notice,
  noticeRef,
}: {
  notice: SaleNotice | null;
  /** The notice takes the focus when an action ends, so the screen reader reads its result. */
  noticeRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div aria-live="polite" className="empty:absolute">
      {notice ? (
        <Alert
          className="focus-ring"
          ref={noticeRef}
          tabIndex={-1}
          variant={notice.ok ? "default" : "warning"}
        >
          {notice.ok ? (
            <CircleCheckIcon aria-hidden="true" />
          ) : (
            <TriangleAlertIcon aria-hidden="true" />
          )}
          <AlertDescription>{notice.message}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
