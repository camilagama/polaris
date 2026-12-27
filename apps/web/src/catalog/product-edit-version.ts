import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import { createContext, useCallback, useContext, useRef } from "react";
import { joinReread, type SameFields, sameTrimmed } from "../lib/join-reread";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { isDirectWriteInDoubt, rpcErrorCode } from "../lib/rpc-error";
import { listLocalCategories, listLocalProducts } from "./local-products";
import type { Workspace } from "./product-commands";
import {
  isProductDraftChanged,
  type ProductDraft,
  productDraftOf,
} from "./product-form";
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

/** The fields the save of an existing product sends. */
type ProductData = Pick<ProductDraft, "categoryId" | "description" | "name">;

const SAME_PRODUCT_DATA: SameFields<ProductData> = {
  categoryId: (one, other) => one === other,
  description: sameTrimmed,
  name: sameTrimmed,
};

/** The product read after a conflict, and the form over it. */
export interface ProductReread {
  /** Read along when the product moved to another category, which the screen may not list yet. */
  categories: CategoryReadModel[] | undefined;
  draftOver: (typed: ProductDraft) => ProductDraft;
  product: ProductReadModel;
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

function isInDoubt(writes: readonly OwnWrite[], id: string): boolean {
  return writes.some(
    (write) => write.productId === id && write.unanswered !== null
  );
}

/**
 * The base after what this window wrote over it, so its own writes are no conflict. A write with no answer counts only
 * when the row holds what it would leave, no further ahead than what this window sent on top of it: further, or with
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
  const keepsData = (from: number) =>
    own.some((write) => write.from === from && !write.unanswered?.data);
  let { data, version } = base;
  for (;;) {
    if (answered(version)) {
      version += 1;
      continue;
    }
    let top = version + 1;
    while (keepsData(top)) {
      top += 1;
    }
    if (row === undefined || row.version <= version || row.version > top) {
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
    ({ version } = row);
  }
  return { data, id: base.id, version };
}

/** A write other than the save of the data: it is noted by the version it was made on. */
export type SendOwnWrite = <
  Result extends { changed?: boolean; product: ProductReadModel },
>(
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

async function readCategoriesNow({
  organizationId,
  workspace,
}: ProductSource): Promise<CategoryReadModel[] | undefined> {
  try {
    if (workspace) {
      const rows = await workspace.stores.writer.rows("categories");
      return listLocalCategories(rows, organizationId);
    }
    const { categories } = await readWithRetry(
      (signal) =>
        orpcClient.category.list({ organizationId, status: "all" }, { signal }),
      { isCurrent: () => true }
    );
    return categories;
  } catch {
    return undefined;
  }
}

/**
 * The version the save of the data sends: the one the form opened on, until the person is told that the product changed,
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
        // only the version right after the one sent is this write's; one that changed nothing wrote nothing
        if (result.changed !== false && result.product.version === from + 1) {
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
      const row = isInDoubt(writesRef.current, base.id)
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
   * and a later change is warned about again. The answer puts the form over that product, so the new version never goes
   * out with an old value nobody typed. A read that fails leaves the old one, which conflicts again.
   */
  const learnFromFailure = useCallback(
    async (
      cause: unknown,
      sent: EditBase | null,
      typed: ProductDraft
    ): Promise<ProductReread | null> => {
      // a new product has no version to learn about
      if (sent === null) {
        return null;
      }
      if (isDirectWriteInDoubt(cause)) {
        writesRef.current.push({
          from: sent.version,
          productId: sent.id,
          unanswered: { data: dataKey(typed) },
        });
        return null;
      }
      if (rpcErrorCode(cause) !== "CONFLICT") {
        return null;
      }
      const screen = { organizationId, status, workspace };
      const row = await readProductNow(screen, sent.id);
      if (!row) {
        return null;
      }
      const base = editBaseOf(row);
      const { categoryId } = base.data;
      // the select shows a category it does not list as its id
      const moved = categoryId !== "" && categoryId !== sent.data.categoryId;
      const categories = moved ? await readCategoriesNow(screen) : undefined;
      if (moved && !categories) {
        return null;
      }
      baseRef.current = base;
      return {
        categories,
        draftOver: (current) => ({
          ...current,
          ...joinReread(SAME_PRODUCT_DATA, {
            opened: sent.data,
            reread: base.data,
            typed: current,
          }),
        }),
        product: row,
      };
    },
    [organizationId, status, workspace]
  );

  /** Whether the data were typed over what the form opened with; a save with no answer leaves that unknown: it counts. */
  const isTypedOver = useCallback((draft: ProductDraft): boolean => {
    const base = baseRef.current;
    return (
      base === null ||
      isInDoubt(writesRef.current, base.id) ||
      isProductDraftChanged(draft, base.data)
    );
  }, []);

  return {
    baseRef,
    baseToSend,
    isTypedOver,
    learnFromFailure,
    sendOwnWrite,
    writesRef,
  };
}
