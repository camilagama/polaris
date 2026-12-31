import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import TagIcon from "lucide-react/dist/esm/icons/tag";
import { type ReactNode, useCallback, useMemo } from "react";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { MoneyText } from "@/ui/hidden-values";
import { ListBlock } from "@/ui/list-block";
import { ListNoResult } from "@/ui/list-notice";
import { RowMenu } from "@/ui/row-menu";
import { RowInitials } from "@/ui/row-tile";
import { RowSkeleton } from "@/ui/skeleton";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import {
  PENDING_SEND_TEXT,
  REJECTED_ON_SEND_TEXT,
  SENDING_TEXT,
} from "../lib/send-state-text";
import type { PendingProduct } from "../offline/product-create";
import { ResolveInAttentionLink } from "../offline/resolve-in-attention-link";
import { listPriceSummary } from "./product-list-price";
import { ProductThumbnail, useThumbnailSequence } from "./product-thumbnail";
import { productInitials } from "./product-search-model";
import { OFFLINE_NOTICE_ID } from "./products-page-parts";
import {
  OPENABLE_ROW_CLASS,
  REGISTRY_LIST_WIDTH,
  RowOpenButton,
} from "./screen-parts";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { MASKED_SPOKEN, maskMoney, useHiddenValues } from "@/lib/hidden-values";
import { cn } from "@/lib/utils";

export type ProductListStatus = "active" | "archived";

/** Everything but creating needs the server to know the product and to be reachable. */
export function lockedReasonFor(
  syncState: PendingProduct | undefined,
  isOffline: boolean
): string | null {
  if (syncState) {
    return "Disponível depois que o cadastro for enviado.";
  }
  return isOffline ? "Disponível quando houver conexão." : null;
}

function syncStateLabel(syncState: PendingProduct): string {
  if (syncState.state === "rejected") {
    return REJECTED_ON_SEND_TEXT;
  }
  return syncState.state === "sending" ? SENDING_TEXT : PENDING_SEND_TEXT;
}

interface RowActions {
  onArchive: (product: ProductReadModel) => void;
  onDelete: (product: ProductReadModel) => void;
  onEdit: (product: ProductReadModel) => void;
  onManageMedia: (product: ProductReadModel) => void;
  onManageVariants: (product: ProductReadModel, focusPrice?: boolean) => void;
  onRestore: (product: ProductReadModel) => void;
}

interface ProductMenuProps extends Omit<RowActions, "onEdit"> {
  locked: boolean;
  pending: boolean;
  product: ProductReadModel;
}

/**
 * The actions of one product besides opening it (the row itself opens it). A locked product (not confirmed yet, or
 * no connection) keeps the menu and shows why in its row.
 */
function ProductMenu({
  locked,
  onArchive,
  onDelete,
  onManageMedia,
  onManageVariants,
  onRestore,
  pending,
  product,
}: ProductMenuProps) {
  const handlePrice = useCallback(
    () => onManageVariants(product, true),
    [onManageVariants, product]
  );
  const handleVariants = useCallback(
    () => onManageVariants(product),
    [onManageVariants, product]
  );
  const handleMedia = useCallback(
    () => onManageMedia(product),
    [onManageMedia, product]
  );
  const handleArchive = useCallback(
    () => onArchive(product),
    [onArchive, product]
  );
  const handleRestore = useCallback(
    () => onRestore(product),
    [onRestore, product]
  );
  const handleDelete = useCallback(
    () => onDelete(product),
    [onDelete, product]
  );
  const disabled = locked || pending;
  return (
    <RowMenu disabled={pending} label={`Mais ações para ${product.name}`}>
      {product.status === "active" && product.variants?.length === 1 ? (
        <DropdownMenuItem disabled={disabled} onClick={handlePrice}>
          Alterar preço
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem disabled={disabled} onClick={handleVariants}>
        Variantes
      </DropdownMenuItem>
      {product.status === "active" ? (
        <DropdownMenuItem disabled={disabled} onClick={handleMedia}>
          Imagens
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuSeparator />
      {product.status === "active" ? (
        <DropdownMenuItem disabled={disabled} onClick={handleArchive}>
          Arquivar
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem disabled={disabled} onClick={handleRestore}>
          Restaurar
        </DropdownMenuItem>
      )}
      {product.status === "archived" ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={disabled}
            onClick={handleDelete}
            variant="destructive"
          >
            Excluir…
          </DropdownMenuItem>
        </>
      ) : null}
    </RowMenu>
  );
}

interface ProductRowProps extends RowActions {
  categoryName: string | null;
  /**
   * Why the actions are unavailable for this product, or null. Said in the row only for a product the server has not
   * confirmed; without a connection the notice at the top of the screen says it once for all of them.
   */
  lockedReason: string | null;
  pendingAction: string | null;
  product: ProductReadModel;
  /** The product was created on this device and the server has not confirmed it yet. */
  syncState: PendingProduct | undefined;
}

function pendingLabelFor(
  pendingAction: string | null,
  productId: string
): string | null {
  if (pendingAction?.includes(`archive:${productId}`)) {
    return "Arquivando…";
  }
  return pendingAction?.includes(`restore:${productId}`)
    ? "Restaurando…"
    : null;
}

/** The reason is in the row for a product not confirmed yet, and in the notice at the top without a connection. */
function reasonRef(
  lockedReason: string | null,
  syncState: PendingProduct | undefined,
  reasonId: string
): string | undefined {
  if (lockedReason === null) {
    return undefined;
  }
  return syncState ? reasonId : OFFLINE_NOTICE_ID;
}

/**
 * "R$ 49,90 · Roupas · Algodão". The price is never cut: the category and the description give way to it, and go to a
 * second line only when less than 4rem is left beside it (a long range on a narrow screen with a large font).
 */
function SupportLine({
  categoryName,
  id,
  product,
}: {
  categoryName: string | null;
  id: string;
  product: ProductReadModel;
}) {
  const [hidden] = useHiddenValues();
  const price = listPriceSummary(product.variants);
  const description = product.description?.replace(/\s+/g, " ").trim();
  const rest = [categoryName ?? "Sem categoria", description]
    .filter(Boolean)
    .join(" · ");
  // the row's button is described by this line: read from the markup, a masked amount would say its dots and its words
  const spoken =
    hidden && price !== null
      ? `${maskMoney(price, MASKED_SPOKEN)} · ${rest}`
      : undefined;
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(SUPPORT_CLASS, "flex min-w-0 flex-wrap")}
        id={spoken === undefined ? id : undefined}
      >
        {price === null ? null : (
          <span className="min-w-0">
            {/* an amount goes whole to the next line; only one wider than the line by itself (a big font at 320 px) breaks inside */}
            <MoneyText
              amountClassName="inline-block max-w-full whitespace-normal [overflow-wrap:anywhere]"
              inline
              text={price}
            />
            <span className="whitespace-pre"> · </span>
          </span>
        )}
        <span className="line-clamp-1 min-w-0 flex-1 basis-16 [overflow-wrap:anywhere]">
          {rest}
        </span>
      </span>
      {spoken === undefined ? null : (
        <span hidden id={id}>
          {spoken}
        </span>
      )}
    </>
  );
}

/* Under the name of a row that opens with a photo: the 40 px of the thumbnail do not grow with the browser font, the gap
   beside it (gap-3) does. */
const PHOTO_NOTE_STYLE = { paddingLeft: "calc(40px + 0.75rem)" };

function RowMark({
  product,
  thumbs,
}: {
  product: ProductReadModel;
  thumbs: boolean;
}) {
  if (thumbs) {
    return (
      <ProductThumbnail
        assetId={product.coverAssetId}
        name={product.name}
        size={40}
      />
    );
  }
  return <RowInitials>{productInitials(product.name)}</RowInitials>;
}

function ProductRow({
  categoryName,
  lockedReason,
  pendingAction,
  product,
  syncState,
  onEdit,
  ...actions
}: ProductRowProps) {
  const pendingLabel = pendingLabelFor(pendingAction, product.id);
  const pending = pendingLabel !== null;
  const handleOpen = useCallback(() => onEdit(product), [onEdit, product]);
  const reasonId = `product-locked-${product.id}`;
  const supportId = `product-support-${product.id}`;
  const pendingId = `product-pending-${product.id}`;
  const describedBy = [
    supportId,
    reasonRef(lockedReason, syncState, reasonId),
    pendingLabel ? pendingId : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const hasExtras = Boolean(syncState || pendingLabel);
  const thumbs = useMediaThumbsEnabled();
  return (
    <ListBlock.Row
      className={`grid items-stretch gap-0 py-0 ${OPENABLE_ROW_CLASS}`}
      data-product-id={product.id}
    >
      <div className="flex items-center gap-3">
        <RowOpenButton
          describedBy={describedBy}
          locked={lockedReason !== null || pending}
          onOpen={handleOpen}
        >
          <RowMark product={product} thumbs={thumbs} />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className={NAME_CLASS}>
              <span className="sr-only">Editar </span>
              {product.name}
            </span>
            <SupportLine
              categoryName={categoryName}
              id={supportId}
              product={product}
            />
          </span>
        </RowOpenButton>
        <ProductMenu
          {...actions}
          locked={lockedReason !== null}
          pending={pending}
          product={product}
        />
      </div>
      {hasExtras ? (
        // under the text of the row, out of its button: a status and a link are their own parts
        <div
          className={cn(
            "grid gap-0.5 pb-2.5",
            !thumbs && "pl-12 max-[17.5rem]:pl-0"
          )}
          style={thumbs ? PHOTO_NOTE_STYLE : undefined}
        >
          {syncState ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Badge
                data-sync-state={syncState.state}
                role="status"
                variant={
                  syncState.state === "rejected" ? "destructive" : "outline"
                }
              >
                {syncStateLabel(syncState)}
              </Badge>
              {syncState.state === "rejected" ? (
                <ResolveInAttentionLink />
              ) : null}
            </div>
          ) : null}
          {syncState && lockedReason ? (
            <p className={SUPPORT_CLASS} id={reasonId}>
              {lockedReason}
            </p>
          ) : null}
          {pendingLabel ? (
            <p className={SUPPORT_CLASS} id={pendingId} role="status">
              {pendingLabel}
            </p>
          ) : null}
        </div>
      ) : null}
    </ListBlock.Row>
  );
}

/** The id of the frame's title: "Carregar mais" finds the rows of the list by it. */
export const PRODUCT_LIST_TITLE_ID = "product-list-title";

const PRODUCT_LIST_TITLE = "Produtos cadastrados";

interface ProductListProps extends RowActions {
  categories: CategoryReadModel[];
  /** "1.248 produtos": the count beside the title, empty while it is not known. */
  count: string;
  isLoading: boolean;
  /** Working from this device's collections while the connection is down. */
  isOffline: boolean;
  /** The commands in flight, as `action:id`, or null. */
  pendingAction: string | null;
  /** What loads the next page: the last line of the frame, before the end of the list. */
  loadMore?: ReactNode;
  /** A new product named after the search; offered on "Ativos" when the search found nobody. */
  onCreateFromSearch?: () => void;
  /** The products that match the search. */
  products: ProductReadModel[];
  /** The typed search; empty when none. */
  query: string;
  status: ProductListStatus;
  /** Products created on this device that the server has not confirmed yet. */
  syncStates: ReadonlyMap<string, PendingProduct>;
  /** How many products the status has, before the search. */
  total: number;
}

export function ProductList({
  categories,
  count,
  isLoading,
  isOffline,
  loadMore,
  onCreateFromSearch,
  pendingAction,
  products,
  query,
  status,
  syncStates,
  total,
  ...actions
}: ProductListProps) {
  const coverIds = useMemo(
    () => products.map((product) => product.coverAssetId),
    [products]
  );
  useThumbnailSequence(coverIds);
  const thumbs = useMediaThumbsEnabled();
  if (isLoading) {
    return (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count={count}
        id={PRODUCT_LIST_TITLE_ID}
        skeleton={<RowSkeleton mark={thumbs ? "photo" : "circle"} />}
        state="loading"
        title={PRODUCT_LIST_TITLE}
      />
    );
  }

  if (total === 0) {
    return (
      <EmptyState
        afterRead
        art={status === "active" ? "products" : undefined}
        icon={TagIcon}
        title={
          status === "active"
            ? "Nenhum produto ainda."
            : "Nenhum produto arquivado."
        }
      />
    );
  }

  if (products.length === 0) {
    return (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count={count}
        emptyNotice={
          <>
            <ListNoResult>Nenhum produto com “{query.trim()}”.</ListNoResult>
            {status === "active" && onCreateFromSearch ? (
              <Button
                data-create-from-search=""
                onClick={onCreateFromSearch}
                type="button"
                variant="outline"
              >
                Cadastrar produto
              </Button>
            ) : null}
          </>
        }
        id={PRODUCT_LIST_TITLE_ID}
        state="filtered-empty"
        title={PRODUCT_LIST_TITLE}
      />
    );
  }

  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name])
  );
  return (
    <ListBlock
      className={REGISTRY_LIST_WIDTH}
      count={count}
      id={PRODUCT_LIST_TITLE_ID}
      state="rows"
      title={PRODUCT_LIST_TITLE}
    >
      {products.map((product) => {
        const syncState = syncStates.get(product.id);
        return (
          <ProductRow
            {...actions}
            categoryName={
              product.categoryId
                ? (categoryNames.get(product.categoryId) ??
                  "Categoria vinculada")
                : null
            }
            key={product.id}
            lockedReason={lockedReasonFor(syncState, isOffline)}
            pendingAction={pendingAction}
            product={product}
            syncState={syncState}
          />
        );
      })}
      {loadMore ? <ListBlock.More>{loadMore}</ListBlock.More> : null}
    </ListBlock>
  );
}
