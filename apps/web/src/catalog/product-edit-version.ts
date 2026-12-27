import type { ProductReadModel } from "@polaris/contracts";
import { createContext, useCallback, useContext, useRef } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { isDirectWriteInDoubt, rpcErrorCode } from "../lib/rpc-error";
import { listLocalProducts } from "./local-products";
import type { Workspace } from "./product-commands";
import { type ProductDraft, productDraftOf } from "./product-form";
import type { ProductListStatus } from "./product-list";

/** What an open edit was typed over: the version its save sends and the data that version holds. */
export interface EditBase {
  data: ProductDraft;
  id: string;
  version: number;
}

export function editBaseOf(product: ProductReadModel): EditBase {
  return {
    data: productDraftOf(product),
    id: product.id,
    version: product.version,
  };
}

/** A write of this window, by the version it was made on: each one moves the version by one. */
export interface OwnWrite {
  from: number;
  productId: string;
  /** Set when no answer came: the data the product holds if it was saved, `null` when the write leaves them. */
  unanswered: { data: string | null } | null;
}

function dataKey({ categoryId, description, name }: ProductDraft): string {
  return JSON.stringify([name.trim(), description.trim(), categoryId]);
}

/**
 * The base after what this window wrote over it, so its own writes are no conflict. A write with no answer counts only
 * when the row is exactly there (plus what was written on top) and holds what it would leave: further ahead, or with
 * other data, somebody else wrote.
 */
function followOwnWrites(
  base: EditBase,
  writes: readonly OwnWrite[],
  row: ProductReadModel | undefined
): EditBase {
  const own = writes.filter((write) => write.productId === base.id);
  const answered = (from: number) =>
    own.some((write) => write.from === from && write.unanswered === null);
  let { data, version } = base;
  for (;;) {
    if (answered(version)) {
      version += 1;
      continue;
    }
    let top = version + 1;
    while (answered(top)) {
      top += 1;
    }
    if (row?.version !== top) {
      break;
    }
    const found = productDraftOf(row);
    const saved = own.some(
      (write) =>
        write.from === version &&
        write.unanswered !== null &&
        dataKey(found) === (write.unanswered.data ?? dataKey(data))
    );
    if (!saved) {
      break;
    }
    data = found;
    version = top;
  }
  return { data, id: base.id, version };
}

/** A write other than the save of the data: it is noted by the version it was made on. */
export type SendOwnWrite = <Result extends { product: ProductReadModel }>(
  productId: string,
  from: number,
  send: () => Promise<Result>
) => Promise<Result>;

/** The sections of the dialog send their writes through this; outside the page nothing is noted. */
export const OwnWriteScope = createContext<SendOwnWrite>(
  (_productId, _from, send) => send()
);

export const useSendOwnWrite = () => useContext(OwnWriteScope);

interface ProductSource {
  organizationId: string;
  status: ProductListStatus;
  workspace: Workspace;
}

/** The product as it is now, or `undefined` when it cannot be read or left the list. */
async function readProductNow(
  { organizationId, status, workspace }: ProductSource,
  id: string
): Promise<ProductReadModel | undefined> {
  try {
    if (workspace) {
      await workspace.runtime.syncNow();
      const rows = await workspace.stores.writer.rows("products");
      return listLocalProducts(rows, organizationId, status, []).find(
        (product) => product.id === id
      );
    }
    const { products } = await readWithRetry(
      (signal) =>
        orpcClient.product.list(
          { organizationId, status, withVariants: false },
          { signal }
        ),
      { isCurrent: () => true }
    );
    return products.find((product) => product.id === id);
  } catch {
    return undefined;
  }
}

/**
 * The version "Salvar alterações" sends: the one the form opened on, until the person is told that the product changed,
 * moved only by what this window itself wrote.
 */
export function useEditVersion(
  source: ProductSource,
  keptWrites: readonly OwnWrite[]
) {
  const { organizationId, status, workspace } = source;
  const baseRef = useRef<EditBase | null>(null);
  const writesRef = useRef<OwnWrite[]>([...keptWrites]);

  const sendOwnWrite = useCallback<SendOwnWrite>(
    async (productId, from, send) => {
      try {
        const result = await send();
        // a write that changed nothing answers with the version it was sent on
        if (result.product.version === from + 1) {
          writesRef.current.push({ from, productId, unanswered: null });
        }
        return result;
      } catch (cause) {
        if (isDirectWriteInDoubt(cause)) {
          writesRef.current.push({
            from,
            productId,
            unanswered: { data: null },
          });
        }
        throw cause;
      }
    },
    []
  );

  /** `listed` is the row on screen; a save with no answer may be on the product already, so it is read first. */
  const baseToSend = useCallback(
    async (listed: ProductReadModel): Promise<EditBase> => {
      const base =
        baseRef.current?.id === listed.id
          ? baseRef.current
          : editBaseOf(listed);
      const inDoubt = writesRef.current.some(
        (write) => write.productId === base.id && write.unanswered !== null
      );
      const row = inDoubt
        ? ((await readProductNow(
            { organizationId, status, workspace },
            base.id
          )) ?? listed)
        : listed;
      const followed = followOwnWrites(base, writesRef.current, row);
      baseRef.current = followed;
      return followed;
    },
    [organizationId, status, workspace]
  );

  /**
   * After a save of the data that failed. A conflict takes the version read now, once: the person is about to be told,
   * and a later change is warned about again. A read that fails leaves the old one, which conflicts again.
   */
  const learnFromFailure = useCallback(
    async (cause: unknown, sent: EditBase | null, typed: ProductDraft) => {
      // a new product has no version to learn about
      if (sent === null) {
        return;
      }
      if (isDirectWriteInDoubt(cause)) {
        writesRef.current.push({
          from: sent.version,
          productId: sent.id,
          unanswered: { data: dataKey(typed) },
        });
        return;
      }
      if (rpcErrorCode(cause) === "CONFLICT") {
        const row = await readProductNow(
          { organizationId, status, workspace },
          sent.id
        );
        if (row) {
          baseRef.current = editBaseOf(row);
        }
      }
    },
    [organizationId, status, workspace]
  );

  return { baseRef, baseToSend, learnFromFailure, sendOwnWrite, writesRef };
}
