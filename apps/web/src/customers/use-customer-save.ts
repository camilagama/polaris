import type {
  CustomerDuplicateMatchReadModel,
  CustomerReadModel,
} from "@polaris/contracts";
import { useCallback, useEffect, useState } from "react";
import { focusIsLost, focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { overlayPendingCustomerEdits } from "../offline/customer-update";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { CustomerDraft } from "./customer-draft";
import {
  CONTACT_REQUIRED_TEXT,
  type ContactError,
  CUSTOMER_EMAIL_INVALID_TEXT,
  hasCustomerContact,
  hasMalformedCustomerEmail,
} from "./customers-model";
import { findLocalDuplicates, toLocalCustomerRow } from "./local-customers";

/**
 * After the server changed a customer, the same row goes into the local
 * collection (when the runtime is on), so the list read from the device shows
 * it at once instead of waiting for the next pull; the pull later writes the
 * same version again.
 */
export async function keepLocalRow(
  workspace: LocalWorkspace | null,
  customer: CustomerReadModel
): Promise<void> {
  if (workspace) {
    await workspace.stores.writer.upsert("customers", [
      toLocalCustomerRow(customer),
    ]);
  }
}

/** The customers that look like the draft: from this device's copy when one is given, else from the server. */
export async function findDuplicateCustomers(
  draft: CustomerDraft,
  organizationId: string,
  workspace: LocalWorkspace | null
): Promise<CustomerDuplicateMatchReadModel[]> {
  if (workspace) {
    const [rows, snapshot] = await Promise.all([
      workspace.stores.writer.rows("customers"),
      workspace.stores.outbox.snapshot(),
    ]);
    return findLocalDuplicates(
      // a phone or e-mail changed by an edit that is still waiting counts
      overlayPendingCustomerEdits(rows, snapshot.commands),
      organizationId,
      { email: draft.email, phone: draft.phone }
    );
  }
  const result = await readWithRetry((signal) =>
    orpcClient.customer.findPossibleDuplicates(
      { email: draft.email, organizationId, phone: draft.phone },
      { signal }
    )
  );
  return result.matches;
}

/**
 * The submit button is disabled while the check runs, and the browser lets the focus go (to the body or to the dialog
 * itself). Someone who has already moved to another field keeps it there.
 */
function focusDuplicatesHeadingIfLost(): void {
  const active = document.activeElement;
  const lost =
    focusIsLost() ||
    active?.getAttribute("role") === "dialog" ||
    (active instanceof HTMLButtonElement && active.type === "submit");
  if (lost) {
    document.getElementById("customer-duplicate-heading")?.focus();
  }
}

export interface CustomerSaveRequest {
  allowPossibleDuplicates: boolean;
  /** The customer being edited, or null for a new one: only a new one is checked for duplicates. */
  editingId: string | null;
  findDuplicates: () => Promise<CustomerDuplicateMatchReadModel[]>;
  focusFailure: () => void;
  onFailure: (
    error: unknown,
    action: "duplicate-check" | "save"
  ) => Promise<void> | void;
  /** Clears what the last action said. */
  onStart: () => void;
  persist: () => Promise<void>;
  setPendingAction: (action: string | null) => void;
}

/**
 * Checking and saving what `CustomerForm` holds, the same in every screen that draws it: the contact rule, the possible
 * duplicates before a new customer, and where the focus goes. What "saving" writes belongs to the screen (`persist`).
 */
export function useCustomerSave(draft: CustomerDraft) {
  const [contactError, setContactError] = useState<ContactError | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<
    CustomerDuplicateMatchReadModel[]
  >([]);
  // any change of the form (typing, picking another customer, clearing) takes the contact error away
  useEffect(() => setContactError(null), [draft]);

  const saveCustomer = useCallback(
    async ({
      allowPossibleDuplicates,
      editingId,
      findDuplicates,
      focusFailure,
      onFailure,
      onStart,
      persist,
      setPendingAction,
    }: CustomerSaveRequest) => {
      if (!hasCustomerContact(draft)) {
        // beside the button and on the fields, not at the top of the page (U-24)
        setContactError({ field: "both", text: CONTACT_REQUIRED_TEXT });
        onStart();
        focusLater(() => document.getElementById("customer-phone")?.focus());
        return;
      }
      if (hasMalformedCustomerEmail(draft)) {
        setContactError({ field: "email", text: CUSTOMER_EMAIL_INVALID_TEXT });
        onStart();
        focusLater(() => document.getElementById("customer-email")?.focus());
        return;
      }
      setContactError(null);

      const needsDuplicateCheck = !(editingId || allowPossibleDuplicates);
      if (editingId) {
        setPendingAction(`update:${editingId}`);
      } else if (allowPossibleDuplicates) {
        setPendingAction("create");
      } else {
        setPendingAction("duplicate-check");
      }
      onStart();
      setDuplicateMatches([]);
      let failureAction: "duplicate-check" | "save" = needsDuplicateCheck
        ? "duplicate-check"
        : "save";
      // the panel of the possible duplicates is read by its own live region (U-25); the focus goes to its heading only if lost
      let outcome: "duplicates" | "failed" | "saved" = "failed";
      try {
        if (needsDuplicateCheck) {
          const matches = await findDuplicates();
          if (matches.length > 0) {
            outcome = "duplicates";
            setDuplicateMatches(matches);
            return;
          }
          failureAction = "save";
        }
        await persist();
        outcome = "saved";
      } catch (error) {
        await onFailure(error, failureAction);
      } finally {
        setPendingAction(null);
        // a failure is said in the form, which is still open, and takes the person to the alert; a save closes the form
        // and its `finalFocus` decides
        if (outcome === "failed") {
          focusFailure();
        } else if (outcome === "duplicates") {
          focusLater(focusDuplicatesHeadingIfLost);
        }
      }
    },
    [draft]
  );

  return {
    contactError,
    duplicateMatches,
    saveCustomer,
    setContactError,
    setDuplicateMatches,
  };
}
