import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import ArrowDownIcon from "lucide-react/dist/esm/icons/arrow-down";
import ArrowUpIcon from "lucide-react/dist/esm/icons/arrow-up";
import { useCallback } from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { InlineConfirm } from "@/ui/inline-confirm";
import { InsetBlock } from "@/ui/inset-block";
import { RowMenu } from "@/ui/row-menu";
import { countText } from "../lib/count-text";
import { formatFileSize } from "../lib/format";
import { productMediaAssetUrl } from "../lib/media-upload";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import {
  COVER_NOTICE,
  type ImageActionAvailability,
  imageActionAvailability,
  imageActionLabel,
  type MoveDirection,
  removeConfirmationText,
  replaceConfirmationText,
} from "./media-commands-model";
import { SUPPORT_CLASS } from "@/ui/title-class";

export function CoverNotice() {
  if (!useMediaThumbsEnabled()) {
    return null;
  }
  return (
    <p className={cn(SUPPORT_CLASS, "text-pretty")} data-cover-notice="">
      {COVER_NOTICE}
    </p>
  );
}

export type ConfirmKind = "remove" | "replace";

type CommandKind = "move" | ConfirmKind;

export interface RunningCommand {
  assetId: string;
  kind: CommandKind;
}

export interface ConfirmRequest {
  assetId: string;
  kind: ConfirmKind;
}

function confirmButtonLabel(kind: ConfirmKind, running: boolean): string {
  if (kind === "remove") {
    return running ? "Removendo…" : "Remover imagem";
  }
  return running ? "Substituindo…" : "Remover e escolher outra";
}

interface ProductMediaItemProps {
  asset: ProductMediaAssetReadModel;
  availability: ImageActionAvailability;
  confirming: ConfirmKind | null;
  count: number;
  index: number;
  onAsk: (assetId: string, kind: ConfirmKind) => void;
  onConfirm: (assetId: string, kind: ConfirmKind) => void;
  onKeep: () => void;
  onMove: (assetId: string, direction: MoveDirection) => void;
  organizationId: string;
  productName: string;
  running: CommandKind | null;
}

function ProductMediaItem({
  asset,
  availability,
  confirming,
  count,
  index,
  onAsk,
  onConfirm,
  onKeep,
  onMove,
  organizationId,
  productName,
  running,
}: ProductMediaItemProps) {
  const { assetId } = asset;
  const position = index + 1;
  const handleMoveEarlier = useCallback(
    () => onMove(assetId, "earlier"),
    [assetId, onMove]
  );
  const handleMoveLater = useCallback(
    () => onMove(assetId, "later"),
    [assetId, onMove]
  );
  const handleAskRemove = useCallback(
    () => onAsk(assetId, "remove"),
    [assetId, onAsk]
  );
  const handleAskReplace = useCallback(
    () => onAsk(assetId, "replace"),
    [assetId, onAsk]
  );
  const handleConfirm = useCallback(() => {
    if (confirming) {
      onConfirm(assetId, confirming);
    }
  }, [assetId, confirming, onConfirm]);
  const opener = useCallback(
    () =>
      document.querySelector<HTMLElement>(
        `[data-asset-id="${assetId}"] [data-media-action="menu"]`
      ),
    [assetId]
  );
  const variantCount = asset.variantIds.length;
  const showCover = useMediaThumbsEnabled() && position === 1;
  const confirmRunning = confirming !== null && running === confirming;

  return (
    <li aria-busy={running !== null} data-asset-id={assetId}>
      <InsetBlock className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 p-3">
        <img
          alt={`${productName}, imagem ${position}`}
          className="size-18 rounded-md bg-muted object-cover outline outline-1 outline-foreground/10 -outline-offset-1"
          height={asset.height}
          loading="lazy"
          src={productMediaAssetUrl(asset, organizationId, undefined, 320)}
          width={asset.width}
        />
        <div className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
              <span>{`Imagem ${position} de\u00a0${count}`}</span>
              {showCover ? <Badge data-cover="">Capa</Badge> : null}
            </p>
            {confirming ? null : (
              <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
                <Button
                  aria-label={imageActionLabel("moveEarlier", index)}
                  data-media-action="moveEarlier"
                  disabled={!availability.moveEarlier}
                  onClick={handleMoveEarlier}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <ArrowUpIcon aria-hidden="true" />
                </Button>
                <Button
                  aria-label={imageActionLabel("moveLater", index)}
                  data-media-action="moveLater"
                  disabled={!availability.moveLater}
                  onClick={handleMoveLater}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <ArrowDownIcon aria-hidden="true" />
                </Button>
                <RowMenu
                  disabled={!(availability.remove || availability.replace)}
                  label={`Mais ações para a imagem ${position}`}
                  triggerProps={{ "data-media-action": "menu" }}
                >
                  <DropdownMenuItem
                    aria-label={imageActionLabel("replace", index)}
                    disabled={!availability.replace}
                    onClick={handleAskReplace}
                  >
                    Substituir
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label={imageActionLabel("remove", index)}
                    disabled={!availability.remove}
                    onClick={handleAskRemove}
                    variant="destructive"
                  >
                    Remover
                  </DropdownMenuItem>
                </RowMenu>
              </div>
            )}
          </div>
          <span className={SUPPORT_CLASS}>
            {`${asset.width} × ${asset.height} · ${formatFileSize(asset.byteSize).replace(" ", "\u00a0")}`}
          </span>
          {variantCount > 0 ? (
            <span className={SUPPORT_CLASS}>
              Associada a {countText(variantCount, "variante", "variantes")}
            </span>
          ) : null}
        </div>
        {confirming ? (
          <InlineConfirm
            action={confirming === "remove" ? "remoção" : "substituição"}
            busy={running !== null}
            className="col-span-full"
            confirmLabel={confirmButtonLabel(confirming, confirmRunning)}
            keepLabel="Manter imagem"
            object={`imagem ${position}`}
            onConfirm={handleConfirm}
            onKeep={onKeep}
            opener={opener}
          >
            {confirming === "remove"
              ? removeConfirmationText({ position, variantCount })
              : replaceConfirmationText({ position, variantCount })}
          </InlineConfirm>
        ) : null}
      </InsetBlock>
    </li>
  );
}

interface ProductMediaListProps {
  assets: ProductMediaAssetReadModel[];
  busy: boolean;
  confirm: ConfirmRequest | null;
  onAsk: (assetId: string, kind: ConfirmKind) => void;
  onConfirm: (assetId: string, kind: ConfirmKind) => void;
  onKeep: () => void;
  onMove: (assetId: string, direction: MoveDirection) => void;
  organizationId: string;
  productName: string;
  running: RunningCommand | null;
}

export function ProductMediaList({
  assets,
  busy,
  confirm,
  onAsk,
  onConfirm,
  onKeep,
  onMove,
  organizationId,
  productName,
  running,
}: ProductMediaListProps) {
  if (assets.length === 0) {
    return <EmptyState bare title="Ainda não há imagens neste produto." />;
  }

  return (
    <ul aria-busy={busy} className="grid gap-2">
      {assets.map((asset, index) => (
        <ProductMediaItem
          asset={asset}
          availability={imageActionAvailability({
            busy,
            count: assets.length,
            index,
          })}
          confirming={confirm?.assetId === asset.assetId ? confirm.kind : null}
          count={assets.length}
          index={index}
          key={asset.assetId}
          onAsk={onAsk}
          onConfirm={onConfirm}
          onKeep={onKeep}
          onMove={onMove}
          organizationId={organizationId}
          productName={productName}
          running={running?.assetId === asset.assetId ? running.kind : null}
        />
      ))}
    </ul>
  );
}
