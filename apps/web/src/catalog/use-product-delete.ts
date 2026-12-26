import type { ProductReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import {
  isConnectionFailure,
  isServerFailureCode,
  isServerFault,
  rpcErrorCode,
} from "../lib/rpc-error";
import { keepLocalRow, type Workspace } from "./product-commands";
import {
  type ProductDeleteRefusal,
  productDeleteRefusal,
  productLeftListNotice,
  productLeftListUnconfirmedNotice,
} from "./product-errors";

const MENU_OF = (productId: string) =>
  `[data-product-id="${productId}"] [aria-label^="Mais ações para"]`;
const STATUS_TAB =
  '[aria-label="Estado dos produtos"] [role="tab"][aria-selected="true"]';

/** One deadline for both reads: the refusal is already known, and the dialog keeps "Excluindo…" without Cancelar until they end. */
const BALANCE_READ_TIMEOUT_MS = 5000;

/**
 * The quantity the product holds in stock, read after the server refused for the balance; `null` when it cannot be read
 * or the deadline passed. No retry on purpose: a new attempt would only delay a refusal the person already has.
 */
async function readBalance(
  organizationId: string,
  productId: string
): Promise<number | null> {
  try {
    const options = { signal: AbortSignal.timeout(BALANCE_READ_TIMEOUT_MS) };
    const { variants } = await orpcClient.product.getVariants(
      { id: productId, organizationId },
      options
    );
    if (variants.length === 0) {
      return null;
    }
    const { entries } = await orpcClient.inventory.listBalances(
      {
        limit: 100,
        organizationId,
        productStatus: "all",
        variantIds: variants.map((variant) => variant.id),
      },
      options
    );
    const total = entries.reduce((sum, entry) => sum + entry.quantity, 0);
    return total > 0 ? total : null;
  } catch {
    return null;
  }
}

/** The neighbour a deletion owes the focus to while the list is read again; `tab` holds it until the person leaves. */
interface AwaitedNeighbour {
  id: string;
  tab: HTMLElement | null;
}

function holdOnStatusTab(awaited: AwaitedNeighbour): HTMLElement | null {
  const tab = document.querySelector<HTMLElement>(STATUS_TAB);
  awaited.tab = tab;
  const left = () => {
    // a window that loses the focus blurs the tab too, and the tab stays the active element
    if (document.activeElement !== tab) {
      awaited.tab = null;
      tab?.removeEventListener("blur", left);
    }
  };
  tab?.addEventListener("blur", left);
  return tab;
}

interface ProductDeleteOptions {
  /** The list of the status on screen, read again after a refusal: the asked product follows it. */
  isLoading: boolean;
  products: ProductReadModel[];
  /** The product is gone: the page says it, reads its plan use again and shows the list. */
  onDeleted: (product: ProductReadModel) => void;
  /** The dialog closed by itself because the product left the list: the page says it and takes the focus to the notice. */
  onLeftList?: (message: string) => void;
  /** What the last action said goes away when this one starts. */
  onStart: () => void;
  organizationId: string;
  /** Reads the list again (a refusal says the list may be old). The answer, when there is one, comes once the read ended. */
  refresh: () => unknown;
  workspace: Workspace;
}

/**
 * "Excluir produto": the asked product, the call and the refusal the dialog shows. The call is always the server's, with
 * the version the list showed; the local row changes only once the server confirmed (`keepLocalRow` with the product it
 * answered). Never a command kept on the device.
 */
export function useProductDelete({
  isLoading,
  onDeleted,
  onLeftList,
  onStart,
  organizationId,
  products,
  refresh,
  workspace,
}: ProductDeleteOptions) {
  const [target, setTarget] = useState<ProductReadModel | null>(null);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<ProductDeleteRefusal | null>(null);
  // a second tap lands before React draws the disabled button
  const sending = useRef<boolean>(false);
  const neighbour = useRef<string | null>(null);
  // a send got no answer or the server failed: the product may have been deleted by it. Stays on until the dialog opens again, so a later refusal cannot read as another device (the refusal itself carries no such mark)
  const unanswered = useRef<boolean>(false);
  // where the focus goes when the dialog closes: the product's own menu after a cancel, a neighbour after a deletion
  const focusAfter = useRef<() => HTMLElement | null>(() => null);
  const awaitedNeighbour = useRef<AwaitedNeighbour | null>(null);
  const [reread, setReread] = useState<AwaitedNeighbour | null>(null);

  const ask = useCallback(
    (product: ProductReadModel, shown: ProductReadModel[]) => {
      const index = shown.findIndex((item) => item.id === product.id);
      const neighbourId = (shown[index + 1] ?? shown[index - 1])?.id ?? null;
      onStart();
      setRefusal(null);
      unanswered.current = false;
      focusAfter.current = () =>
        document.querySelector<HTMLElement>(MENU_OF(product.id));
      neighbour.current = neighbourId;
      setTarget(product);
    },
    [onStart]
  );

  /** The list read again has the product with a newer version: the dialog asks about that one, and sends its version. */
  const retarget = useCallback((product: ProductReadModel) => {
    if (!sending.current) {
      setTarget(product);
    }
  }, []);

  const cancel = useCallback(() => {
    if (!sending.current) {
      setTarget(null);
      setRefusal(null);
    }
  }, []);

  /** After a deletion: the neighbour's menu, or, while the server's list is read again, the status tab first. */
  const aimAtNeighbour = useCallback(
    (id: string | null, read: unknown) => {
      // without the local copy the list is a skeleton until read again, and the neighbour's menu leaves with it
      const awaited =
        !workspace && id && read instanceof Promise ? { id, tab: null } : null;
      awaitedNeighbour.current = awaited;
      focusAfter.current = () =>
        awaited && awaitedNeighbour.current === awaited
          ? holdOnStatusTab(awaited)
          : ((id ? document.querySelector<HTMLElement>(MENU_OF(id)) : null) ??
            document.querySelector<HTMLElement>(STATUS_TAB));
      if (awaited) {
        // a failed read swaps the list for its alert: no menu to go to, and the wait ends the same way
        Promise.resolve(read).then(() => setReread(awaited));
      }
    },
    [workspace]
  );

  const confirm = useCallback(async () => {
    if (!target || sending.current) {
      return;
    }
    sending.current = true;
    setPending(true);
    setRefusal(null);
    try {
      const result = await orpcClient.product.delete({
        expectedVersion: target.version,
        id: target.id,
        organizationId,
      });
      // the server already deleted it: a failed write on this device must not read as a refusal
      await keepLocalRow(workspace, result.product).catch(() => undefined);
      setTarget(null);
      onDeleted(result.product);
      aimAtNeighbour(neighbour.current, refresh());
    } catch (cause: unknown) {
      const stock =
        (cause as { data?: { reason?: unknown } } | null)?.data?.reason ===
        "product_stock_not_empty"
          ? await readBalance(organizationId, target.id)
          : null;
      if (
        isConnectionFailure(cause) ||
        isServerFault(cause) ||
        isServerFailureCode(rpcErrorCode(cause))
      ) {
        unanswered.current = true;
      }
      const next = productDeleteRefusal(cause, target.name, stock, new Date());
      setRefusal(next);
      if (next.reread) {
        workspace?.runtime.syncNow().catch(() => undefined);
        refresh();
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  }, [aimAtNeighbour, onDeleted, organizationId, refresh, target, workspace]);

  const listed = target
    ? products.find((item) => item.id === target.id)
    : undefined;
  useEffect(() => {
    if (target === null || isLoading || pending) {
      return;
    }
    if (listed === undefined) {
      onLeftList?.(
        unanswered.current
          ? productLeftListUnconfirmedNotice(target.name)
          : productLeftListNotice(target.name)
      );
      cancel();
    } else if (
      listed.version !== target.version ||
      listed.name !== target.name
    ) {
      retarget(listed);
    }
  }, [cancel, isLoading, listed, onLeftList, pending, retarget, target]);

  // after the render that draws the list read again
  useEffect(() => {
    if (!reread || isLoading || awaitedNeighbour.current !== reread) {
      return;
    }
    awaitedNeighbour.current = null;
    const { id, tab } = reread;
    // another tab may be the selected one by now, chosen by a tap that did not take the focus
    if (
      tab &&
      document.activeElement === tab &&
      tab.getAttribute("aria-selected") === "true"
    ) {
      document.querySelector<HTMLElement>(MENU_OF(id))?.focus();
    }
  }, [isLoading, reread]);

  const finalFocus = useCallback(() => focusAfter.current() ?? true, []);

  return {
    ask,
    cancel,
    confirm,
    finalFocus,
    pending,
    refusal,
    retarget,
    target,
  };
}
