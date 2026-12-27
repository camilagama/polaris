import type {
  ProductMediaAssetReadModel,
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  InvalidMediaCropError,
  MediaImageTooLargeError,
  type NormalizedMediaCropRect,
  UnsupportedMediaImageError,
} from "@polaris/domain/catalog/media";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { CheckableOption } from "@/ui/checkable-option";
import { Field, FieldDescription, FieldLegend, FieldSet } from "@/ui/field";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import { ImageRowSkeleton } from "@/ui/skeleton";
import { SlowReadNote } from "@/ui/slow-read-note";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { variantValuesText } from "../lib/default-variant-text";
import { focusIsLost } from "../lib/focus";
import { markLegalAcceptanceRequired } from "../lib/legal-acceptance";
import {
  listProductMedia,
  prepareMediaUploadFile,
  removeProductMedia,
  reorderProductMedia,
  uploadProductMedia,
} from "../lib/media-upload";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useHoldSwap } from "../lib/unsent-work";
import { endSessionHere } from "../offline/runtime/session-ended";
import { loadErrorMessage } from "../sales/sale-form-model";
import {
  LimitHelp,
  NearLimitNotice,
  useLimitFocus,
  useLimitHelp,
  useNearLimitRead,
} from "../subscription/limit-help";
import {
  describeMediaFailure,
  isMediaItemGone,
  isMediaLegalAcceptanceRequired,
  isMediaSessionEnded,
  MEDIA_IMAGE_TOO_LARGE_TEXT,
  type MediaFailure,
  type MediaFailureContext,
  type MoveDirection,
  movedAssetOrder,
  movedNotice,
  PRODUCT_IMAGES_LIMIT_REACHED,
  removedNotice,
  replacementAbandonedText,
  replacementDoneText,
  replacementPendingText,
  STORE_IMAGES_LIMIT_REACHED,
  unreadRefusalMessage,
} from "./media-commands-model";
import { adjustCropWithKey, cropArrowKeys } from "./media-crop-model";
import { ProductMediaCropField } from "./product-media-crop";
import { ProductMediaFilePicker } from "./product-media-file-picker";
import {
  type ConfirmKind,
  type ConfirmRequest,
  CoverNotice,
  ProductMediaList,
  type RunningCommand,
} from "./product-media-list";

interface ProductMediaPanelProps {
  organizationId: string;
  product: ProductReadModel;
}

interface CropPoint {
  clientX: number;
  clientY: number;
  x: number;
  y: number;
}

/** A gesture on the photo, with what it puts back if the device cancels it. */
interface CropDrag extends CropPoint {
  before: {
    crop: NormalizedMediaCropRect;
    uploadCommandId: string | null;
  };
}

interface ImageDimensions {
  height: number;
  width: number;
}

const UPLOAD_LABEL = "Enviar imagem";

/** Read with "Enviar imagem" while no file is chosen. */
const UPLOAD_REASON_ID = "product-media-upload-reason";

const fullImageCrop: NormalizedMediaCropRect = {
  height: 1,
  width: 1,
  x: 0,
  y: 0,
};

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

async function readImageDimensions(url: string): Promise<ImageDimensions> {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
    throw new UnsupportedMediaImageError();
  }
  return { height: image.naturalHeight, width: image.naturalWidth };
}

function cropFromDrag(
  start: CropPoint,
  end: CropPoint
): NormalizedMediaCropRect {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    height: Math.abs(end.y - start.y),
    width: Math.abs(end.x - start.x),
    x,
    y,
  };
}

interface ListRefusal {
  shown: string;
  unread: string;
}

function mediaFailure(
  context: MediaFailureContext,
  error: unknown
): MediaFailure {
  if (error instanceof MediaImageTooLargeError) {
    return {
      message: MEDIA_IMAGE_TOO_LARGE_TEXT,
      reloadList: false,
    };
  }
  if (error instanceof UnsupportedMediaImageError) {
    return {
      message:
        "Não foi possível ler este arquivo. Use JPEG, PNG, WebP ou HEIC.",
      reloadList: false,
    };
  }
  if (error instanceof InvalidMediaCropError) {
    return {
      message: "A área de recorte não é válida. Selecione uma área maior.",
      reloadList: false,
    };
  }
  if (isMediaSessionEnded(error)) {
    // media calls are plain fetches, not oRPC: tell the shell here that the session is over, as the oRPC client does
    endSessionHere();
  } else if (isMediaLegalAcceptanceRequired(error)) {
    // not a refused session: the shell shows the fixed notice with `/aceite`, as the oRPC client does
    markLegalAcceptanceRequired();
  }
  return describeMediaFailure(context, error);
}

/** The text on screen is a refusal by the plan's limit: the way to the Pro goes with it, only while it shows. */
function isImageLimitText(error: string): boolean {
  return (
    error === STORE_IMAGES_LIMIT_REACHED ||
    error === PRODUCT_IMAGES_LIMIT_REACHED
  );
}

// the picker button is off while a photo is prepared: a browser may leave it as the active element, drop the focus to the page, or leave it on the dialog that holds the panel
function focusIsLostOnPicker(picker: HTMLElement | null): boolean {
  const active = document.activeElement;
  return (
    focusIsLost() ||
    active === picker ||
    (active !== null && active === picker?.closest("[role='dialog']"))
  );
}

// the dialog that holds the panel takes the focus for itself when the control that had it leaves
function focusHeadingIfLost(
  heading: HTMLElement | null,
  panel: HTMLElement | null
) {
  const active = document.activeElement;
  if (
    focusIsLost() ||
    (active !== null && active === panel?.closest("[role='dialog']"))
  ) {
    heading?.focus();
  }
}

function focusItemAction(
  panel: HTMLElement | null,
  request: { assetId: string; fallbacks: readonly string[] }
) {
  for (const action of request.fallbacks) {
    const target = panel?.querySelector<HTMLButtonElement>(
      `[data-asset-id="${request.assetId}"] [data-media-action="${action}"]`
    );
    if (target && !target.disabled) {
      target.focus();
      return;
    }
  }
}

function focusPicker(picker: HTMLButtonElement | null, onlyIfLost: boolean) {
  if (!onlyIfLost || focusIsLostOnPicker(picker)) {
    picker?.focus({ preventScroll: true });
  }
}

type FocusRequest =
  | { assetId: string; fallbacks: readonly string[]; type: "item" }
  | { type: "file" }
  | { ifLost: boolean; type: "picker" }
  | { type: "heading" }
  | { type: "headingIfLost" }
  | { type: "upload" };

interface VariantOptionProps {
  checked: boolean;
  disabled: boolean;
  label: string;
  onToggle: (variantId: string) => void;
  variantId: string;
}

interface UploadActionProps {
  /** A file is being prepared or an image command runs: the label says which, and the button is off. */
  busy: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  hasFile: boolean;
  label: string;
}

/** "Enviar imagem": with no file chosen it is off but reachable, and the reason is written under it. */
function UploadAction({ busy, buttonRef, hasFile, label }: UploadActionProps) {
  const needsFile = !(hasFile || busy);
  return (
    <div className="grid gap-1 min-[30rem]:justify-items-end">
      <Button
        aria-describedby={needsFile ? UPLOAD_REASON_ID : undefined}
        aria-disabled={needsFile || undefined}
        className="max-[29.99rem]:w-full"
        disabled={busy}
        ref={buttonRef}
        size="xl"
        type="submit"
      >
        {label}
      </Button>
      {needsFile ? (
        <p className={SUPPORT_CLASS} id={UPLOAD_REASON_ID}>
          Escolha uma imagem para enviar.
        </p>
      ) : null}
    </div>
  );
}

function VariantOption({
  checked,
  disabled,
  label,
  onToggle,
  variantId,
}: VariantOptionProps) {
  const handleChange = useCallback(
    () => onToggle(variantId),
    [onToggle, variantId]
  );
  return (
    <CheckableOption
      checked={checked}
      disabled={disabled}
      onCheckedChange={handleChange}
    >
      {label}
    </CheckableOption>
  );
}

interface VariantsRead {
  key: string;
  message: string | null;
  recovered: boolean;
  retrying: boolean;
  variants: ProductVariantConfigurationReadModel | null;
}

const NO_VARIANTS_READ = {
  message: null,
  recovered: false,
  retrying: false,
  variants: null,
} satisfies Omit<VariantsRead, "key">;

/** Read at the first drawing, at each new version of the product (its variants may be others) and at a retry. */
function useProductVariants(
  organizationId: string,
  productId: string,
  productVersion: number
) {
  const key = `${organizationId}:${productId}`;
  const [state, setState] = useState<VariantsRead>({
    ...NO_VARIANTS_READ,
    key,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    // another read of the same product keeps what is on screen until its answer; another product begins clean
    setState((prev) =>
      prev.key === key ? prev : { ...NO_VARIANTS_READ, key }
    );
    readWithRetry(
      (signal) =>
        orpcClient.product.getVariants(
          { id: productId, organizationId },
          { signal }
        ),
      { isCurrent: () => current }
    )
      .then((variants) => {
        if (current) {
          setState((prev) => ({
            ...NO_VARIANTS_READ,
            key,
            recovered:
              prev.key === key &&
              (prev.recovered || prev.retrying || prev.message !== null),
            variants,
          }));
        }
      })
      .catch((cause: unknown) => {
        if (current) {
          setState((prev) => ({
            ...NO_VARIANTS_READ,
            key,
            message: loadErrorMessage(cause, "as variantes"),
            // the options already read stay, with their marks; "not configured" may be what this read came to replace
            variants:
              prev.key === key && prev.variants?.configured
                ? prev.variants
                : null,
          }));
        }
      });
    return () => {
      current = false;
    };
  }, [attempt, key, organizationId, productId, productVersion]);
  const retry = useCallback(() => {
    setState((prev) => ({ ...prev, message: null, retrying: true }));
    setAttempt((value) => value + 1);
  }, []);
  // a read that belongs to the product shown before has nothing to say about this one
  const read = state.key === key ? state : { ...NO_VARIANTS_READ, key };
  return { read, retry };
}

interface VariantsAreaProps {
  availableVariants: ProductVariantConfigurationReadModel["variants"];
  unconfigured: boolean;
  disabled: boolean;
  onRetry: () => void;
  onToggle: (variantId: string) => void;
  read: VariantsRead;
  retryFocus: ReturnType<typeof useFocusTitleWhenGone<HTMLElement>>;
  selectedVariantIds: string[];
}

function VariantsArea({
  availableVariants,
  disabled,
  onRetry,
  onToggle,
  read,
  retryFocus,
  selectedVariantIds,
  unconfigured,
}: VariantsAreaProps) {
  let options: ReactNode = null;
  if (availableVariants.length > 0) {
    options = (
      <FieldSet>
        <div className="grid gap-0.5">
          <FieldLegend className="mb-0" variant="label">
            Associar também às variantes
          </FieldLegend>
          <FieldDescription>
            A imagem continua no produto e também aparece nas variantes
            marcadas.
          </FieldDescription>
        </div>
        <div className="flex flex-wrap gap-3">
          {availableVariants.map((variant) => (
            <VariantOption
              checked={selectedVariantIds.includes(variant.id)}
              disabled={disabled}
              key={variant.id}
              label={variantValuesText(variant)}
              onToggle={onToggle}
              variantId={variant.id}
            />
          ))}
        </div>
      </FieldSet>
    );
  } else if (unconfigured) {
    options = (
      <p className={cn(SUPPORT_CLASS, "text-pretty")}>
        Configure as variantes do produto para associar imagens a combinações
        específicas.
      </p>
    );
  }
  const boxed = read.message !== null || read.retrying || read.recovered;
  // the same element with or without the box: another one would draw the options again and drop their focus
  return (
    <section
      aria-label={boxed ? "Variantes do produto" : undefined}
      className={boxed ? "focus-ring grid gap-4" : "contents"}
      ref={retryFocus.title}
      tabIndex={boxed ? -1 : undefined}
    >
      {read.message === null ? null : (
        <ReadErrorNotice
          message={read.message}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={onRetry}
          tone="warning"
        />
      )}
      {read.retrying ? (
        <p className={SUPPORT_CLASS} role="status">
          Carregando variantes…
        </p>
      ) : null}
      {options}
      {options === null && read.recovered && !read.retrying ? (
        <p className={SUPPORT_CLASS} role="status">
          Variantes carregadas.
        </p>
      ) : null}
    </section>
  );
}

/** The tab "Imagens" of the product dialog: sending, cutting and ordering the images, each command on its own. */
export function ProductMediaPanel({
  organizationId,
  product,
}: ProductMediaPanelProps) {
  const [assets, setAssets] = useState<ProductMediaAssetReadModel[]>([]);
  const [selectedVariantIds, setSelectedVariantIds] = useState<string[]>([]);
  const [preparedFile, setPreparedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDimensions, setPreviewDimensions] =
    useState<ImageDimensions | null>(null);
  const [crop, setCrop] = useState<NormalizedMediaCropRect>(fullImageCrop);
  const [dragStart, setDragStart] = useState<CropDrag | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [uploadCommandId, setUploadCommandId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the plan's limit refused the image (L2, L3 of the corte 1.6): the way to the Pro goes with the text, which takes
  // the focus; the picked photo stays, to send once a place is free
  const limitHelp = useLimitHelp();
  const errorRef = useRef<HTMLDivElement | null>(null);
  const focusLimit = useLimitFocus(errorRef);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadVersion, setReloadVersion] = useState(0);
  // each upload or removal changes the use of the plan's images: the warning reads it again
  const [usageVersion, setUsageVersion] = useState(0);
  const nearLimit = useNearLimitRead("images", usageVersion);
  const [running, setRunning] = useState<RunningCommand | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [replacementPending, setReplacementPending] = useState(false);
  // a photo picked and prepared that was not sent yet
  useHoldSwap(preparedFile !== null, UPLOAD_LABEL);
  const fileSelectionGeneration = useRef(0);
  const assetsVersion = useRef(0);
  const listLoaded = useRef(false);
  const commandLock = useRef<boolean>(false);
  const focusRequest = useRef<FocusRequest | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileButtonRef = useRef<HTMLButtonElement | null>(null);
  const uploadButtonRef = useRef<HTMLButtonElement | null>(null);
  const listRetryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadError !== null && !isLoading
  );
  const listHeadingRef = listRetryFocus.title;
  const imagesBusy = running !== null || isUploading;
  const focusBlocked = imagesBusy || isPreparing;

  const { read: variantsRead, retry: retryVariants } = useProductVariants(
    organizationId,
    product.id,
    product.version
  );
  const variantsFocus = useFocusTitleWhenGone<HTMLElement>(
    variantsRead.message !== null
  );
  const availableVariants =
    variantsRead.variants?.variants.filter((variant) => !variant.isDefault) ??
    [];

  const showReadFailure = useCallback(
    (message: string, quiet: boolean, refusal?: ListRefusal) => {
      if (refusal) {
        // the refusal's reason stays; only a text still on screen from it changes, never a newer message
        setError((shown) => (shown === refusal.shown ? refusal.unread : shown));
      } else if (quiet && listLoaded.current) {
        setError(message);
      }
      if (!(quiet && listLoaded.current)) {
        // a list that never loaded is not an empty list: it says why and offers "Tentar novamente"
        setLoadError(message);
      }
    },
    []
  );

  const loadAssets = useCallback(
    async (
      quiet = false,
      refusal?: ListRefusal,
      beforeShown?: (media: ProductMediaAssetReadModel[]) => void
    ) => {
      assetsVersion.current += 1;
      const version = assetsVersion.current;
      if (!quiet) {
        setIsLoading(true);
      }
      try {
        const result = await readWithRetry(
          (signal) =>
            listProductMedia({
              organizationId,
              productId: product.id,
              signal,
            }),
          { isCurrent: () => version === assetsVersion.current }
        );
        // A newer list, or the answer of a command, already replaced this one.
        if (version === assetsVersion.current) {
          listLoaded.current = true;
          beforeShown?.(result.media);
          setAssets(result.media);
          setLoadError(null);
          if (!quiet) {
            setError(null);
          }
        }
      } catch (cause: unknown) {
        if (version === assetsVersion.current) {
          showReadFailure(mediaFailure("list", cause).message, quiet, refusal);
        }
      } finally {
        // only the read that is current ends the skeleton: a replaced one must not show an empty list for the next
        if (version === assetsVersion.current) {
          setIsLoading(false);
        }
      }
    },
    [organizationId, product.id, showReadFailure]
  );

  useEffect(() => {
    listLoaded.current = false;
    loadAssets();
    return () => {
      // leaving the screen makes the read in progress, and its retries, no longer current
      assetsVersion.current += 1;
    };
  }, [loadAssets, reloadVersion]);

  // Moves focus after a command or a confirmation step, once the buttons it
  // targets are enabled again (a disabled button cannot take focus).
  // A layout effect: a passive one, left pending by an earlier commit, runs after a tap that came in between and
  // spends the request before the command changes the screen.
  useLayoutEffect(() => {
    const request = focusRequest.current;
    if (!request || focusBlocked) {
      return;
    }
    focusRequest.current = null;
    if (request.type === "picker") {
      focusPicker(fileButtonRef.current, request.ifLost);
    } else if (request.type === "file") {
      fileButtonRef.current?.focus();
      fileButtonRef.current?.scrollIntoView?.({ block: "center" });
    } else if (request.type === "heading") {
      listHeadingRef.current?.focus();
    } else if (request.type === "headingIfLost") {
      focusHeadingIfLost(listHeadingRef.current, panelRef.current);
    } else if (request.type === "upload") {
      uploadButtonRef.current?.focus();
    } else {
      focusItemAction(panelRef.current, request);
    }
  });

  const failCommand = useCallback(
    (context: MediaFailureContext, cause: unknown, focusedAssetId?: string) => {
      const failure = mediaFailure(context, cause);
      setError(failure.message);
      if (failure.limit) {
        limitHelp.show(failure.limit);
        focusLimit();
      }
      if (failure.reloadList) {
        // the read that drops the image that held the focus removes its menu with the commit: the title takes the focus only if nothing else has it
        loadAssets(
          true,
          {
            shown: failure.message,
            unread: unreadRefusalMessage(cause) ?? failure.message,
          },
          (media) => {
            if (
              focusedAssetId !== undefined &&
              !media.some((asset) => asset.assetId === focusedAssetId)
            ) {
              focusRequest.current = { type: "headingIfLost" };
            }
          }
        );
      }
      return failure;
    },
    [focusLimit, limitHelp.show, loadAssets]
  );

  useEffect(
    () => () => {
      fileSelectionGeneration.current += 1;
    },
    []
  );

  useEffect(
    () => () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl]
  );

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const selected = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!selected) {
        return;
      }

      fileSelectionGeneration.current += 1;
      const generation = fileSelectionGeneration.current;
      setPreparedFile(null);
      setPreviewUrl(null);
      setPreviewDimensions(null);
      setUploadCommandId(null);
      setError(null);
      setNotice(null);
      setIsPreparing(true);
      try {
        const file = await prepareMediaUploadFile(selected);
        if (generation !== fileSelectionGeneration.current) {
          return;
        }
        const objectUrl = URL.createObjectURL(file);
        let dimensions: ImageDimensions;
        try {
          dimensions = await readImageDimensions(objectUrl);
        } catch (cause: unknown) {
          URL.revokeObjectURL(objectUrl);
          throw cause;
        }
        if (generation !== fileSelectionGeneration.current) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setPreparedFile(file);
        setPreviewUrl(objectUrl);
        setPreviewDimensions(dimensions);
        setCrop(fullImageCrop);
        // a gesture left open on the photo replaced must not put its command id back on this one
        setDragStart(null);
        setSelectedVariantIds([]);
        setUploadCommandId(crypto.randomUUID());
      } catch (cause: unknown) {
        if (generation !== fileSelectionGeneration.current) {
          return;
        }
        setPreparedFile(null);
        setPreviewUrl(null);
        setPreviewDimensions(null);
        setUploadCommandId(null);
        setError(mediaFailure("prepare", cause).message);
      } finally {
        if (generation === fileSelectionGeneration.current) {
          focusRequest.current ??= { ifLost: true, type: "picker" };
          setIsPreparing(false);
        }
      }
    },
    []
  );

  const normalizedPointer = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return { clientX: event.clientX, clientY: event.clientY, x: 0, y: 0 };
      }
      return {
        clientX: event.clientX,
        clientY: event.clientY,
        x: clamp((event.clientX - bounds.left) / bounds.width),
        y: clamp((event.clientY - bounds.top) / bounds.height),
      };
    },
    []
  );

  const handleCropPointerDown = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (isUploading || event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const point = normalizedPointer(event);
      // a second finger (pinch) must not take the first one's half-drawn area as the one to put back
      const before = dragStart?.before ?? { crop, uploadCommandId };
      setDragStart({ ...point, before });
      setCrop({ height: 0.001, width: 0.001, x: point.x, y: point.y });
      setUploadCommandId(crypto.randomUUID());
    },
    [crop, dragStart, isUploading, normalizedPointer, uploadCommandId]
  );

  const handleCropPointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (dragStart && !isUploading) {
        setCrop(cropFromDrag(dragStart, normalizedPointer(event)));
      }
    },
    [dragStart, isUploading, normalizedPointer]
  );

  const handleCropPointerUp = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (dragStart && !isUploading) {
        const end = normalizedPointer(event);
        const moved = Math.hypot(
          end.clientX - dragStart.clientX,
          end.clientY - dragStart.clientY
        );
        const selection = cropFromDrag(dragStart, end);
        setCrop(
          moved < 4 || selection.width < 0.005 || selection.height < 0.005
            ? fullImageCrop
            : selection
        );
        setDragStart(null);
        setUploadCommandId(crypto.randomUUID());
      }
    },
    [dragStart, isUploading, normalizedPointer]
  );

  const handleUseFullImage = useCallback(() => {
    setDragStart(null);
    setCrop(fullImageCrop);
    setUploadCommandId(crypto.randomUUID());
  }, []);

  const handleCropPointerCancel = useCallback(() => {
    if (dragStart) {
      setDragStart(null);
      setCrop(dragStart.before.crop);
      setUploadCommandId(dragStart.before.uploadCommandId);
    }
  }, [dragStart]);

  const handleCropPreviewKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (isUploading || !cropArrowKeys.has(event.key)) {
        return;
      }
      event.preventDefault();
      setDragStart(null);
      setCrop((current) =>
        adjustCropWithKey(current, event.key, {
          alt: event.altKey,
          shift: event.shiftKey,
        })
      );
      setUploadCommandId(crypto.randomUUID());
    },
    [isUploading]
  );
  const handleToggleAdjusting = useCallback(
    () => setAdjusting((current) => !current),
    []
  );

  // another set of marked variants is another command
  const changeVariants = useCallback((change: (ids: string[]) => string[]) => {
    const commandId = crypto.randomUUID();
    setUploadCommandId(commandId);
    // the finger is still drawing: a cancel puts the crop back, never the command id of the other variants
    setDragStart(
      (drag) =>
        drag && {
          ...drag,
          before: { ...drag.before, uploadCommandId: commandId },
        }
    );
    setSelectedVariantIds(change);
  }, []);

  const handleVariantToggle = useCallback(
    (variantId: string) =>
      changeVariants((current) =>
        current.includes(variantId)
          ? current.filter((value) => value !== variantId)
          : [...current, variantId]
      ),
    [changeVariants]
  );

  // a marked variant that the newest read no longer brings leaves the marks, so it is not sent
  const readVariantList = variantsRead.variants?.variants;
  useEffect(() => {
    if (!readVariantList) {
      return;
    }
    const existing = new Set(readVariantList.map((variant) => variant.id));
    if (selectedVariantIds.some((id) => !existing.has(id))) {
      changeVariants((current) => current.filter((id) => existing.has(id)));
    }
  }, [changeVariants, readVariantList, selectedVariantIds]);

  const handleReload = useCallback(
    () => setReloadVersion((version) => version + 1),
    []
  );

  const handleUpload = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!preparedFile || imagesBusy) {
        return;
      }

      // what is sent is settled: a cancel arriving later must not bring back another crop or command id
      setDragStart(null);
      setIsUploading(true);
      setError(null);
      setNotice(null);
      const commandId = uploadCommandId ?? crypto.randomUUID();
      setUploadCommandId(commandId);
      try {
        await uploadProductMedia({
          crop,
          file: preparedFile,
          organizationId,
          productId: product.id,
          uploadCommandId: commandId,
          variantIds: selectedVariantIds,
        });
        setNotice(
          replacementPending
            ? replacementDoneText
            : "Imagem adicionada ao produto."
        );
        setReplacementPending(false);
        setPreparedFile(null);
        focusRequest.current = { type: "file" };
        setPreviewUrl(null);
        setPreviewDimensions(null);
        setSelectedVariantIds([]);
        setUploadCommandId(null);
        setReloadVersion((version) => version + 1);
        setUsageVersion((version) => version + 1);
      } catch (cause: unknown) {
        // the plan's limit text takes the focus itself; any other refusal leaves the picked photo, so the way back is "Enviar imagem", off while sending
        if (!failCommand("upload", cause).limit) {
          focusRequest.current = { type: "upload" };
        }
      } finally {
        setIsUploading(false);
      }
    },
    [
      crop,
      failCommand,
      imagesBusy,
      organizationId,
      preparedFile,
      product.id,
      replacementPending,
      selectedVariantIds,
      uploadCommandId,
    ]
  );

  const handleMove = useCallback(
    async (assetId: string, direction: MoveDirection) => {
      if (commandLock.current || isUploading) {
        return;
      }
      const index = assets.findIndex((asset) => asset.assetId === assetId);
      const order = movedAssetOrder(
        assets.map((asset) => asset.assetId),
        index,
        direction
      );
      if (!order) {
        return;
      }
      commandLock.current = true;
      setRunning({ assetId, kind: "move" });
      setConfirm(null);
      setError(null);
      setNotice(null);
      focusRequest.current = {
        assetId,
        fallbacks:
          direction === "earlier"
            ? ["moveEarlier", "moveLater", "menu"]
            : ["moveLater", "moveEarlier", "menu"],
        type: "item",
      };
      try {
        const result = await reorderProductMedia({
          assetIds: order,
          organizationId,
          productId: product.id,
        });
        assetsVersion.current += 1;
        setAssets(result.media);
        const to = result.media.findIndex((asset) => asset.assetId === assetId);
        setNotice(movedNotice({ from: index + 1, to: to + 1 }));
      } catch (cause: unknown) {
        failCommand("reorder", cause, assetId);
      } finally {
        commandLock.current = false;
        setRunning(null);
      }
    },
    [assets, failCommand, isUploading, organizationId, product.id]
  );

  const handleAsk = useCallback(
    (assetId: string, kind: ConfirmKind) => {
      if (commandLock.current || isUploading) {
        return;
      }
      setError(null);
      setNotice(null);
      setConfirm({ assetId, kind });
    },
    [isUploading]
  );

  const handleKeep = useCallback(() => {
    if (commandLock.current) {
      return;
    }
    setConfirm(null);
  }, []);

  const handleConfirm = useCallback(
    async (assetId: string, kind: ConfirmKind) => {
      if (commandLock.current || isUploading) {
        return;
      }
      const position = assets.findIndex((asset) => asset.assetId === assetId);
      commandLock.current = true;
      setRunning({ assetId, kind });
      setError(null);
      setNotice(null);
      try {
        const result = await removeProductMedia({
          assetId,
          organizationId,
          productId: product.id,
        });
        // Removing is idempotent: "already gone" leaves the same list.
        assetsVersion.current += 1;
        setAssets((current) =>
          current.filter((asset) => asset.assetId !== assetId)
        );
        if (kind === "replace") {
          setReplacementPending(true);
          focusRequest.current = { type: "file" };
        } else {
          setNotice(removedNotice(result.removed, position + 1));
          focusRequest.current = { type: "heading" };
        }
        setUsageVersion((version) => version + 1);
        loadAssets(true);
      } catch (cause: unknown) {
        failCommand("remove", cause, assetId);
        focusRequest.current = isMediaItemGone(cause)
          ? { type: "heading" }
          : { assetId, fallbacks: ["menu"], type: "item" };
      } finally {
        commandLock.current = false;
        setConfirm(null);
        setRunning(null);
      }
    },
    [assets, failCommand, isUploading, loadAssets, organizationId, product.id]
  );

  const handleAbandonReplacement = useCallback(() => {
    fileSelectionGeneration.current += 1;
    setReplacementPending(false);
    setPreparedFile(null);
    setPreviewUrl(null);
    setPreviewDimensions(null);
    setUploadCommandId(null);
    setIsPreparing(false);
    setError(null);
    setNotice(replacementAbandonedText);
    focusRequest.current = { ifLost: false, type: "picker" };
  }, []);

  let uploadButtonLabel = UPLOAD_LABEL;
  if (isPreparing) {
    uploadButtonLabel = "Preparando…";
  }
  if (isUploading) {
    uploadButtonLabel = "Processando…";
  }

  let list: ReactNode;
  if (isLoading) {
    list = (
      <div aria-busy="true" role="status">
        <span className="sr-only">Carregando imagens…</span>
        <ImageRowSkeleton />
        <p className={`${SUPPORT_CLASS} min-h-4.5`}>
          <SlowReadNote announce={false} />
        </p>
      </div>
    );
  } else if (loadError) {
    list = (
      <ReadErrorNotice
        message={loadError}
        onBlur={listRetryFocus.onBlur}
        onFocus={listRetryFocus.onFocus}
        onRetry={handleReload}
      />
    );
  } else {
    list = (
      <ProductMediaList
        assets={assets}
        busy={imagesBusy}
        confirm={confirm}
        onAsk={handleAsk}
        onConfirm={handleConfirm}
        onKeep={handleKeep}
        onMove={handleMove}
        organizationId={organizationId}
        productName={product.name}
        running={running}
      />
    );
  }

  return (
    <div className="grid gap-4" ref={panelRef}>
      {error ? (
        <Alert ref={errorRef} tabIndex={-1} variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {error}
            <LimitHelp help={limitHelp.help} shown={isImageLimitText(error)} />
          </AlertDescription>
        </Alert>
      ) : null}
      {notice ? <ResultAlert tone="success">{notice}</ResultAlert> : null}

      {replacementPending ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription stacked>
            {replacementPendingText}
            <Button
              disabled={isUploading}
              onClick={handleAbandonReplacement}
              type="button"
              variant="outline"
            >
              Desistir da substituição
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <form className="grid gap-4" onSubmit={handleUpload}>
        <Field>
          <ProductMediaFilePicker
            buttonRef={fileButtonRef}
            disabled={isPreparing || imagesBusy}
            fileName={
              isPreparing ? "Preparando…" : (preparedFile?.name ?? null)
            }
            inputRef={fileInputRef}
            onChange={handleFileChange}
          />
          <FieldDescription>
            JPEG, PNG e WebP; HEIC do iPhone é convertido neste aparelho. Até 20
            MB.
          </FieldDescription>
        </Field>

        {isPreparing ? (
          <p className={SUPPORT_CLASS} role="status">
            Preparando a imagem para recorte…
          </p>
        ) : null}

        {previewUrl ? (
          <ProductMediaCropField
            adjusting={adjusting}
            crop={crop}
            dimensions={previewDimensions}
            disabled={isUploading}
            onKeyDown={handleCropPreviewKeyDown}
            onPointerCancel={handleCropPointerCancel}
            onPointerDown={handleCropPointerDown}
            onPointerMove={handleCropPointerMove}
            onPointerUp={handleCropPointerUp}
            onToggleAdjusting={handleToggleAdjusting}
            onUseFullImage={handleUseFullImage}
            previewUrl={previewUrl}
          />
        ) : null}

        <VariantsArea
          availableVariants={availableVariants}
          unconfigured={variantsRead.variants?.configured === false}
          disabled={isUploading}
          onRetry={retryVariants}
          onToggle={handleVariantToggle}
          read={variantsRead}
          retryFocus={variantsFocus}
          selectedVariantIds={selectedVariantIds}
        />

        <UploadAction
          buttonRef={uploadButtonRef}
          busy={isPreparing || imagesBusy}
          hasFile={preparedFile !== null}
          label={uploadButtonLabel}
        />
        <NearLimitNotice
          hidden={error !== null && isImageLimitText(error)}
          holdSpace={!nearLimit.settled}
          view={nearLimit.view}
        />
      </form>

      <section
        aria-labelledby="product-media-list-heading"
        className="grid gap-3 border-border border-t pt-4"
      >
        <h3
          className="focus-ring text-section"
          id="product-media-list-heading"
          ref={listHeadingRef}
          tabIndex={-1}
        >
          Imagens associadas
        </h3>
        <CoverNotice />
        {list}
      </section>
    </div>
  );
}
