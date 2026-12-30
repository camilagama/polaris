import type {
  ProductReadModel,
  PublicCatalogProfileReadModel,
} from "@polaris/contracts";
import {
  MAX_PUBLIC_DESCRIPTION_LENGTH,
  MAX_PUBLIC_NAME_LENGTH,
  MAX_SLUG_LENGTH,
  MIN_SLUG_LENGTH,
} from "@polaris/domain/catalog/public-catalog";
import EyeOffIcon from "lucide-react/dist/esm/icons/eye-off";
import GlobeIcon from "lucide-react/dist/esm/icons/globe";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type FormEvent, useCallback, useId, useState } from "react";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { CopyButton, type CopyResult } from "@/ui/copy-button";
import { EmptyState } from "@/ui/empty-state";
import { FactLine } from "@/ui/fact-line";
import { FieldLegend, FieldSeparator, FieldSet } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { ListBlock } from "@/ui/list-block";
import { NoResultNotice } from "@/ui/list-notice";
import { NewTabHint } from "@/ui/new-tab-hint";
import { ResultAlert } from "@/ui/result-notice";
import { RowInitials } from "@/ui/row-tile";
import { Switch } from "@/ui/switch";
import { TextLink } from "@/ui/text-link";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { SUBSCRIPTION_HREF } from "../app-shell/navigation-model";
import { pluralWord, quantityText } from "../lib/count-text";
import { formatQuantity } from "../lib/format";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { listCountText } from "./list-page-model";
import { listPriceSummary } from "./product-list-price";
import { ProductTextAreaField, ProductTextField } from "./product-fields";
import { filterProducts, productInitials } from "./product-search-model";
import { ProductSearch } from "./products-page-parts";
import type { ProfileField, ProfileFieldError } from "./public-catalog-errors";
import {
  type CatalogVisibility,
  MAX_PUBLIC_CONTACT_LENGTH,
  type PublicProfileDraft,
  countShown,
  publicUrl,
  slugFromName,
} from "./public-catalog-model";
import { HIDE_ALL_ID, SHOW_ALL_ID } from "./public-catalog-command-focus";
import { LoadMoreButton, useListPage } from "./screen-parts";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { MASKED_SPOKEN, maskMoney, useHiddenValues } from "@/lib/hidden-values";
import { cn } from "@/lib/utils";

/** The id of the notice of the plan: the controls it turns off point at it, so they read why. */
export const PLAN_NOTICE_ID = "public-catalog-plan-notice";

const VISIBILITY_TEXT: Readonly<Record<CatalogVisibility, string>> = {
  live: "No ar: qualquer pessoa com o endereço vê os produtos escolhidos.",
  off: "Fora do ar: ninguém vê o catálogo.",
  "waiting-plan": "Fora do ar. Seu plano não inclui o catálogo.",
};

const LIVE_NONE_CHOSEN_TEXT =
  "No ar, mas sem nenhum produto. Escolha em Produtos, abaixo, o que aparece.";
const LIVE_NO_PRODUCT_TEXT =
  "No ar, mas sem nenhum produto. Cadastre um produto e escolha mostrá-lo no catálogo.";

interface ActiveProducts {
  shown: number;
  total: number;
}

function visibilityText(
  visibility: CatalogVisibility,
  activeProducts: ActiveProducts | undefined
): string {
  if (visibility === "live" && activeProducts?.shown === 0) {
    return activeProducts.total > 0
      ? LIVE_NONE_CHOSEN_TEXT
      : LIVE_NO_PRODUCT_TEXT;
  }
  return VISIBILITY_TEXT[visibility];
}

const SLUG_RULE_TEXT = `${MIN_SLUG_LENGTH} a ${MAX_SLUG_LENGTH} letras minúsculas, números ou hífen.`;
// the address left behind is free at once (ADR 0069): a link already shared stops opening the store
const SLUG_CHANGE_TEXT = `${SLUG_RULE_TEXT} Ao salvar, o link antigo deixa de abrir o seu catálogo.`;

const VISIBILITY_ICON = {
  live: GlobeIcon,
  off: EyeOffIcon,
  "waiting-plan": TriangleAlertIcon,
} as const;

/** What a command said, shown next to the button that ran it (U-49). */
interface ActionFeedback {
  error: string | null;
  notice: string | null;
}

/**
 * The two live regions of a command, always in the tree so a message that appears is announced: the notice is
 * polite, the error is an alert. Empty, they take no room: they go inside the block of what ran the command, not as
 * a cell of a grid (a grid would leave a gap for each), and the message brings its own top margin. The region speaks,
 * so the box inside it does not (`announce={false}`), and it is never mounted only when there is a message.
 */
function ActionMessages({ error, notice }: ActionFeedback) {
  return (
    <>
      <div role="status">
        {notice ? (
          <ResultAlert announce={false} className="mt-2" tone="success">
            {notice}
          </ResultAlert>
        ) : null}
      </div>
      <div role="alert">
        {error ? (
          <ResultAlert announce={false} className="mt-2" tone="error">
            {error}
          </ResultAlert>
        ) : null}
      </div>
    </>
  );
}

/** The text of the error of one field of the form, or nothing. */
function problemOf(
  field: ProfileField,
  problem: ProfileFieldError | null
): string | undefined {
  return problem?.field === field ? problem.message : undefined;
}

interface ProfileFormProps {
  changed: boolean;
  disabled: boolean;
  draft: PublicProfileDraft;
  feedback: ActionFeedback;
  /** The first save creates the profile; later ones edit it. */
  hasProfile: boolean;
  onChange: (draft: PublicProfileDraft) => void;
  /** Offline the commands send nothing and say why (the connection notice). */
  online: boolean;
  onSlugEdited: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  pending: boolean;
  problem: ProfileFieldError | null;
  /** A read in the air may bring a new version of the profile: the form holds the old one until it lands. */
  settling?: boolean;
  /** The address the server holds; left out before the first save. */
  savedSlug?: string | undefined;
  slugEdited: boolean;
}

const SAVE_REASON_ID = "public-profile-save-reason";
const PROFILE_TITLE_ID = "public-profile-title";

export function ProfileForm(props: ProfileFormProps) {
  const { draft, onChange, onSlugEdited, problem, slugEdited } = props;
  const handleName = useCallback(
    (publicName: string) => {
      // the address follows the name until the organization types its own
      onChange({
        ...draft,
        publicName,
        slug: slugEdited ? draft.slug : slugFromName(publicName),
      });
    },
    [draft, onChange, slugEdited]
  );
  const handleSlug = useCallback(
    (slug: string) => {
      onSlugEdited();
      onChange({ ...draft, slug });
    },
    [draft, onChange, onSlugEdited]
  );
  const handleDescription = useCallback(
    (description: string) => onChange({ ...draft, description }),
    [draft, onChange]
  );
  const handleWhatsapp = useCallback(
    (whatsapp: string) => onChange({ ...draft, whatsapp }),
    [draft, onChange]
  );
  const handleInstagram = useCallback(
    (instagram: string) => onChange({ ...draft, instagram }),
    [draft, onChange]
  );
  const saveLabel = props.hasProfile ? SAVE_CHANGES_TEXT : "Criar perfil";
  const addressChanges =
    props.savedSlug !== undefined &&
    draft.slug.trim().toLowerCase() !== props.savedSlug;

  // offline, nothing to save, or the plan does not allow it: the button says so by aria-disabled and the reason is read with it.
  // A read without a command also uses aria-disabled: a disabled button would drop the focus it holds to the body
  let reasonId = connectionControlProps(props.online)["aria-describedby"];
  if (reasonId === undefined && props.disabled) {
    reasonId = PLAN_NOTICE_ID;
  } else if (reasonId === undefined && !props.changed) {
    reasonId = SAVE_REASON_ID;
  }
  const off = props.pending || props.settling === true;
  const { onSubmit } = props;
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      // Enter in a field submits even when the button is off
      if (off || reasonId !== undefined) {
        event.preventDefault();
        return;
      }
      onSubmit(event);
    },
    [off, onSubmit, reasonId]
  );

  return (
    <Block aria-labelledby={PROFILE_TITLE_ID} className="min-w-0">
      <BlockHeader id={PROFILE_TITLE_ID} title="Perfil público" />
      <BlockPanel>
        <form className="grid gap-4" noValidate onSubmit={handleSubmit}>
          <p className={cn(SUPPORT_CLASS, "text-pretty")}>
            O que você digitar aqui é o que aparece. Nada é copiado do seu
            cadastro, da sua conta ou do plano.
          </p>
          <FieldSet>
            <FieldLegend>Como a loja aparece</FieldLegend>
            <ProductTextField
              error={problemOf("publicName", problem)}
              id="public-name"
              label="Nome público"
              maxLength={MAX_PUBLIC_NAME_LENGTH}
              onChange={handleName}
              value={draft.publicName}
            />
            <ProductTextField
              autoCapitalize="none"
              error={problemOf("slug", problem)}
              hint={addressChanges ? SLUG_CHANGE_TEXT : SLUG_RULE_TEXT}
              id="public-slug"
              label="Endereço"
              maxLength={MAX_SLUG_LENGTH}
              onChange={handleSlug}
              spellCheck={false}
              value={draft.slug}
            />
            <ProductTextAreaField
              error={problemOf("description", problem)}
              hint={`${quantityText(
                MAX_PUBLIC_DESCRIPTION_LENGTH - draft.description.length,
                "caractere restante",
                "caracteres restantes"
              )}.`}
              id="public-description"
              label="Descrição"
              maxLength={MAX_PUBLIC_DESCRIPTION_LENGTH}
              onChange={handleDescription}
              optional
              value={draft.description}
            />
          </FieldSet>
          <FieldSeparator />
          <FieldSet>
            <FieldLegend>Contato</FieldLegend>
            <ProductTextField
              error={problemOf("whatsapp", problem)}
              id="public-whatsapp"
              inputMode="tel"
              label="WhatsApp"
              maxLength={MAX_PUBLIC_CONTACT_LENGTH}
              onChange={handleWhatsapp}
              optional
              placeholder="(11) 91234-5678"
              value={draft.whatsapp}
            />
            <ProductTextField
              autoCapitalize="none"
              error={problemOf("instagram", problem)}
              id="public-instagram"
              label="Instagram"
              maxLength={MAX_PUBLIC_CONTACT_LENGTH}
              onChange={handleInstagram}
              optional
              placeholder="minhaloja"
              spellCheck={false}
              value={draft.instagram}
            />
          </FieldSet>
          <div>
            <div className="grid gap-2 md:flex md:items-center md:gap-3">
              <Button
                aria-describedby={reasonId}
                aria-disabled={off || reasonId !== undefined || undefined}
                disabled={props.pending}
                size="xl"
                type="submit"
              >
                {props.pending ? SAVING_TEXT : saveLabel}
              </Button>
              {reasonId === SAVE_REASON_ID ? (
                <p className={SUPPORT_CLASS} id={SAVE_REASON_ID}>
                  Nada mudou para salvar.
                </p>
              ) : null}
            </div>
            <ActionMessages {...props.feedback} />
          </div>
        </form>
      </BlockPanel>
    </Block>
  );
}

interface SwitchCardProps {
  /** Left out while the screen does not know, so the card never claims an empty catalog it cannot see. */
  activeProducts?: ActiveProducts | undefined;
  canOpenSubscription: boolean;
  changed: boolean;
  feedback: ActionFeedback;
  online: boolean;
  onToggle: () => void;
  pending: boolean;
  planBlocks: boolean;
  profile: PublicCatalogProfileReadModel | null;
  publicOrigin: string | null;
  visibility: CatalogVisibility;
}

const SWITCH_REASON_ID = "public-catalog-switch-reason";
const PRODUCTS_LIST_LABEL = "Produtos do catálogo";

type AddressNotice = CopyResult | "share-failed";

const ADDRESS_NOTICE_TEXT: Readonly<Record<AddressNotice, string>> = {
  copied: "Endereço copiado.",
  failed: "Não foi possível copiar. Selecione o endereço e copie.",
  "share-failed": "Não foi possível compartilhar. Copie o endereço.",
};

/** The person closed the sheet, or tapped again while it was still open: neither is a failure to report. */
const QUIET_SHARE_REFUSALS: readonly string[] = [
  "AbortError",
  "InvalidStateError",
];

/**
 * The address of the live catalog, written once: the link that opens it, the address itself and "Copiar" in one row that
 * breaks when it does not fit, as in Ajuda. Copying needs no connection. Without the clipboard (an http page, an old
 * browser) the person selects the address.
 */
function LiveAddress({ address }: { address: string }) {
  const [notice, setNotice] = useState<AddressNotice | null>(null);
  const canShare = typeof navigator.share === "function";
  const share = useCallback(() => {
    // no await before this call: the browser only opens the sheet while the tap is still being handled
    navigator.share({ url: address }).then(
      () =>
        setNotice((current) => (current === "share-failed" ? null : current)),
      (error: unknown) => {
        if (
          !(
            error instanceof DOMException &&
            QUIET_SHARE_REFUSALS.includes(error.name)
          )
        ) {
          setNotice("share-failed");
        }
      }
    );
  }, [address]);
  const copyButton = <CopyButton onResult={setNotice} text={address} />;
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-5">
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <TextLink href={address} rel="noopener noreferrer" target="_blank">
            Abrir o catálogo
            <NewTabHint />
          </TextLink>
          <span className={cn(SUPPORT_CLASS, "[overflow-wrap:anywhere]")}>
            {address}
          </span>
        </p>
        {canShare ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-5">
            {copyButton}
            <Button
              aria-label="Compartilhar o endereço do catálogo"
              onClick={share}
              size="sm"
              type="button"
              variant="outline"
            >
              Compartilhar
            </Button>
          </div>
        ) : (
          copyButton
        )}
      </div>
      {/* a sentence that reports the result of an action stays in the foreground, never the muted tone */}
      <p className="m-0 not-empty:mt-2 text-support" role="status">
        {notice ? ADDRESS_NOTICE_TEXT[notice] : null}
      </p>
    </div>
  );
}

export function SwitchCard(props: SwitchCardProps) {
  const { profile } = props;
  const address = profile ? publicUrl(props.publicOrigin, profile.slug) : null;
  const Icon = VISIBILITY_ICON[props.visibility];

  // off for a reason that is on the screen: no connection (its notice), unsaved changes (the hint below) or the plan (its notice at the top)
  let reasonId = connectionControlProps(props.online)["aria-describedby"];
  if (reasonId === undefined && props.changed) {
    reasonId = SWITCH_REASON_ID;
  } else if (
    reasonId === undefined &&
    props.planBlocks &&
    profile &&
    !profile.published
  ) {
    reasonId = PLAN_NOTICE_ID;
  }
  const { onToggle } = props;
  const handleClick = useCallback(() => {
    if (reasonId === undefined) {
      onToggle();
    }
  }, [onToggle, reasonId]);

  return (
    <Block aria-labelledby="catalog-switch" className="min-w-0">
      <BlockHeader id="catalog-switch" title="Catálogo" />
      <BlockPanel>
        <p
          className={
            props.visibility === "waiting-plan"
              ? "flex items-start gap-2 text-warning"
              : "flex items-start gap-2"
          }
          role="status"
        >
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {visibilityText(props.visibility, props.activeProducts)}
            {props.visibility === "waiting-plan" &&
            props.canOpenSubscription ? (
              <>
                {" "}
                <TextLink href={SUBSCRIPTION_HREF}>Ver Assinatura</TextLink>
              </>
            ) : null}
          </span>
        </p>
        {profile ? (
          <div>
            <Button
              aria-describedby={reasonId}
              aria-disabled={reasonId !== undefined || undefined}
              disabled={props.pending}
              onClick={handleClick}
              type="button"
              variant={profile.published ? "outline" : "default"}
            >
              {profile.published ? "Desligar catálogo" : "Ligar catálogo"}
            </Button>
            <ActionMessages {...props.feedback} />
          </div>
        ) : (
          <p className={SUPPORT_CLASS}>
            Salve o perfil para poder ligar o catálogo.
          </p>
        )}
        {props.changed && profile ? (
          <p className={SUPPORT_CLASS} id={SWITCH_REASON_ID}>
            Salve o perfil antes de ligar ou desligar o catálogo.
          </p>
        ) : null}
        {address && props.visibility === "live" ? (
          <LiveAddress address={address} />
        ) : null}
      </BlockPanel>
    </Block>
  );
}

/** Off for a reason that is on the screen: no connection (the shell's notice) or the plan (the notice at the top). */
function offReasonId(online: boolean, planReason: boolean) {
  const connection = connectionControlProps(online)["aria-describedby"];
  if (connection !== undefined) {
    return connection;
  }
  return planReason ? PLAN_NOTICE_ID : undefined;
}

const NONZERO_DIGIT = /[1-9]/;

/** The public catalog takes 0,00 as no price (public-catalog.md), while Produtos shows it as an amount. */
function catalogPriceSummary(variants: ProductReadModel["variants"]) {
  return listPriceSummary(
    variants?.map((variant) =>
      variant.listPrice !== null && NONZERO_DIGIT.test(variant.listPrice)
        ? variant
        : { ...variant, listPrice: null }
    )
  );
}

const OUT_OF_STOCK_TEXT = "Sem saldo";

interface SupportLineProps {
  id: string;
  outOfStock: boolean;
  price: string;
}

/** The switch is described by this line: read from the markup, a masked amount would say its dots and its words. */
function SupportLine({ id, outOfStock, price }: SupportLineProps) {
  const [hidden] = useHiddenValues();
  // an amount goes whole to the next line; only one wider than the line by itself breaks inside
  const amount = (
    <MoneyText
      amountClassName="inline-block max-w-full whitespace-normal [overflow-wrap:anywhere]"
      inline
      text={price}
    />
  );
  return (
    <>
      {/* the clip is what hides the dot of a fact that wraps (`FactLine`) */}
      <span
        className={cn(SUPPORT_CLASS, "overflow-hidden")}
        id={hidden ? undefined : id}
      >
        {outOfStock ? (
          <FactLine
            facts={[
              { content: amount, key: "price" },
              { content: OUT_OF_STOCK_TEXT, key: "stock" },
            ]}
          />
        ) : (
          amount
        )}
      </span>
      {hidden ? (
        <span hidden id={id}>
          {maskMoney(price, MASKED_SPOKEN)}
          {outOfStock ? ` · ${OUT_OF_STOCK_TEXT}` : null}
        </span>
      ) : null}
    </>
  );
}

interface ProductRowProps {
  onToggle: (productId: string, show: boolean) => void;
  outOfStock: boolean;
  pending: boolean;
  product: ProductReadModel;
  reasonId: string | undefined;
  shown: boolean;
}

function ProductRow({
  onToggle,
  outOfStock,
  pending,
  product,
  reasonId,
  shown,
}: ProductRowProps) {
  // an off switch for a reason on the screen still answers the touch, and does nothing
  const handleChange = useCallback(() => {
    if (reasonId === undefined) {
      onToggle(product.id, !shown);
    }
  }, [onToggle, product.id, reasonId, shown]);
  const supportId = useId();
  const price = catalogPriceSummary(product.variants);
  const describedBy = [price === null ? undefined : supportId, reasonId]
    .filter(Boolean)
    .join(" ");
  return (
    <ListBlock.Row className="px-0 md:px-0">
      <RowInitials>{productInitials(product.name)}</RowInitials>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className={NAME_CLASS}>{product.name}</span>
        {price === null ? null : (
          <SupportLine id={supportId} outOfStock={outOfStock} price={price} />
        )}
      </span>
      <Switch
        aria-describedby={describedBy || undefined}
        aria-disabled={reasonId !== undefined || pending || undefined}
        aria-label={`Mostrar ${product.name} no catálogo`}
        checked={shown}
        disabled={pending}
        onCheckedChange={handleChange}
      />
    </ListBlock.Row>
  );
}

/** What used to sit as two grey lines under the title: said once, in the (i) of the block (DESIGN.md, "Texto curto"). */
const PRODUCTS_HELP = {
  about: "Produtos",
  text: "Produto arquivado ou removido sai do catálogo sozinho. Custo, estoque e SKU nunca aparecem no catálogo.",
} as const;

interface ProductsCardProps {
  feedback: ActionFeedback;
  onChange: (productIds: string[], show: boolean) => void;
  online: boolean;
  pending: boolean;
  planBlocks: boolean;
  products: ProductReadModel[];
  shown: ReadonlySet<string>;
  /** The products with stock; absent or null while not known, and then no row speaks of stock. */
  withStock?: ReadonlySet<string> | null;
}

export function ProductsCard(props: ProductsCardProps) {
  const { onChange, products, shown, withStock = null } = props;
  const shownCount = countShown(products, shown);
  const [query, setQuery] = useState("");
  const found = filterProducts(products, query);
  const page = useListPage(found, query);
  const handleToggle = useCallback(
    (productId: string, show: boolean) => onChange([productId], show),
    [onChange]
  );
  const allShown = shownCount === products.length;
  const showAllReason = offReasonId(
    props.online,
    props.planBlocks && !allShown
  );
  const hideAllReason = offReasonId(
    props.online,
    props.planBlocks && shownCount === 0
  );
  const handleShowAll = useCallback(() => {
    if (showAllReason !== undefined) {
      return;
    }
    onChange(
      products
        .filter((product) => !shown.has(product.id))
        .map((product) => product.id),
      true
    );
  }, [onChange, products, shown, showAllReason]);
  const handleHideAll = useCallback(() => {
    if (hideAllReason !== undefined) {
      return;
    }
    onChange(
      products
        .filter((product) => shown.has(product.id))
        .map((product) => product.id),
      false
    );
  }, [hideAllReason, onChange, products, shown]);

  return (
    <Block aria-labelledby="catalog-products" className="min-w-0">
      <BlockHeader
        className="gap-y-5"
        help={PRODUCTS_HELP}
        action={
          <div className="flex flex-wrap gap-3">
            <Button
              aria-describedby={showAllReason}
              aria-disabled={showAllReason !== undefined || undefined}
              disabled={
                props.pending || (allShown && showAllReason === undefined)
              }
              id={SHOW_ALL_ID}
              onClick={handleShowAll}
              size="sm"
              type="button"
              variant="outline"
            >
              Mostrar todos
            </Button>
            <Button
              aria-describedby={hideAllReason}
              aria-disabled={hideAllReason !== undefined || undefined}
              disabled={
                props.pending ||
                (shownCount === 0 && hideAllReason === undefined)
              }
              id={HIDE_ALL_ID}
              onClick={handleHideAll}
              size="sm"
              type="button"
              variant="outline"
            >
              Tirar todos
            </Button>
          </div>
        }
        id="catalog-products"
        title="Produtos"
      />
      <BlockPanel>
        <div>
          <p className={SUPPORT_CLASS}>
            {formatQuantity(shownCount)} de {formatQuantity(products.length)}{" "}
            {pluralWord(products.length, "produto", "produtos")} no catálogo.
          </p>
          <ActionMessages {...props.feedback} />
        </div>
        {products.length === 0 ? (
          <EmptyState
            afterRead
            bare
            title="Você ainda não tem produtos ativos."
          />
        ) : (
          <>
            <ProductSearch fill onChange={setQuery} value={query} />
            {/* "Mostrar todos" and "Tirar todos" keep acting on every active product, not on the search. The count region is always in the tree so a screen reader announces the first count put into it; empty it is `absolute`, which leaves no gap row and, unlike `display: none`, stays in the accessibility tree. */}
            <p
              aria-live="polite"
              className={cn(SUPPORT_CLASS, "empty:absolute")}
            >
              {query.trim() !== "" && found.length > 0
                ? listCountText(found.length, products.length, query, [
                    "produto",
                    "produtos",
                  ])
                : null}
            </p>
          </>
        )}
        {products.length > 0 && found.length === 0 ? (
          <NoResultNotice>Nenhum produto com “{query.trim()}”.</NoResultNotice>
        ) : null}
        {found.length > 0 ? (
          <ul
            aria-label={PRODUCTS_LIST_LABEL}
            className="divide-y divide-border"
          >
            {page.items.map((product) => {
              const isShown = shown.has(product.id);
              return (
                <ProductRow
                  key={product.id}
                  onToggle={handleToggle}
                  outOfStock={withStock !== null && !withStock.has(product.id)}
                  pending={props.pending}
                  product={product}
                  reasonId={offReasonId(
                    props.online,
                    props.planBlocks && !isShown
                  )}
                  shown={isShown}
                />
              );
            })}
          </ul>
        ) : null}
        {page.hasMore ? (
          <LoadMoreButton
            listLabel={PRODUCTS_LIST_LABEL}
            onClick={page.loadMore}
            shown={page.items.length}
          />
        ) : null}
      </BlockPanel>
    </Block>
  );
}
