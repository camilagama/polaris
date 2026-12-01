import type {
  ProductReadModel,
  PublicCatalogProfileReadModel,
} from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import EyeOffIcon from "lucide-react/dist/esm/icons/eye-off";
import GlobeIcon from "lucide-react/dist/esm/icons/globe";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type FormEvent, useCallback, useState } from "react";
import { Badge } from "@/ui/badge";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { FieldLegend, FieldSeparator, FieldSet } from "@/ui/field";
import { NewTabHint } from "@/ui/new-tab-hint";
import { TextLink } from "@/ui/text-link";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { formatQuantity } from "../lib/format";
import { listCountText } from "./list-page-model";
import { ProductTextAreaField, ProductTextField } from "./product-fields";
import { filterByName } from "./product-search-model";
import { ProductSearch } from "./products-page-parts";
import type { ProfileField, ProfileFieldError } from "./public-catalog-errors";
import {
  type CatalogVisibility,
  MAX_PUBLIC_DESCRIPTION,
  MAX_PUBLIC_NAME,
  type PublicProfileDraft,
  publicUrl,
  slugFromName,
} from "./public-catalog-model";
import { LoadMoreButton, useListPage } from "./screen-parts";

/** The id of the notice of the plan: the controls it turns off point at it, so they read why. */
export const PLAN_NOTICE_ID = "public-catalog-plan-notice";

const VISIBILITY_TEXT: Readonly<Record<CatalogVisibility, string>> = {
  live: "No ar: qualquer pessoa com o endereço vê os produtos escolhidos.",
  off: "Fora do ar: ninguém vê o catálogo.",
  "waiting-plan":
    "Ligado, mas fora do ar: o plano atual não inclui o catálogo público. Tudo fica guardado e volta ao ar quando o plano incluir.",
};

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
 * a cell of a grid (a grid would leave a gap for each), and the message brings its own top margin. An icon goes with
 * each, so the color is never alone.
 */
function ActionMessages({ error, notice }: ActionFeedback) {
  return (
    <>
      <div role="status">
        {notice ? (
          <p className="mt-2 flex items-start gap-1.5 font-medium text-support">
            <CircleCheckIcon
              aria-hidden="true"
              className="mt-px size-4 shrink-0"
            />
            {notice}
          </p>
        ) : null}
      </div>
      <div role="alert">
        {error ? (
          <p className="mt-2 flex items-start gap-1.5 font-medium text-destructive text-support">
            <CircleAlertIcon
              aria-hidden="true"
              className="mt-px size-4 shrink-0"
            />
            {error}
          </p>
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
  publicOrigin: string | null;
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
  const saveLabel = props.hasProfile ? "Salvar alterações" : "Criar perfil";
  const example = draft.slug.trim() || "seu-endereco";
  const preview = publicUrl(props.publicOrigin, example) ?? `/${example}`;

  // offline, nothing to save, or the plan does not allow it: the button says so by aria-disabled and the reason is read with it
  let reasonId = connectionControlProps(props.online)["aria-describedby"];
  if (reasonId === undefined && props.disabled) {
    reasonId = PLAN_NOTICE_ID;
  } else if (reasonId === undefined && !props.changed) {
    reasonId = SAVE_REASON_ID;
  }
  const { onSubmit } = props;
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      // Enter in a field submits even when the button is off
      if (reasonId !== undefined) {
        event.preventDefault();
        return;
      }
      onSubmit(event);
    },
    [onSubmit, reasonId]
  );

  return (
    <Block aria-labelledby={PROFILE_TITLE_ID} className="min-w-0">
      <BlockHeader id={PROFILE_TITLE_ID} title="Perfil público" />
      <BlockPanel>
        <form className="grid gap-4" noValidate onSubmit={handleSubmit}>
          <p className="text-muted-foreground text-support">
            O que você digitar aqui é o que aparece. Nada é copiado do seu
            cadastro, do seu login ou do plano.
          </p>
          <FieldSet>
            <FieldLegend>Como a loja aparece</FieldLegend>
            <ProductTextField
              error={problemOf("publicName", problem)}
              id="public-name"
              label="Nome público"
              maxLength={MAX_PUBLIC_NAME}
              onChange={handleName}
              value={draft.publicName}
            />
            <ProductTextField
              autoCapitalize="none"
              className="[&_[data-slot=field-description]]:[overflow-wrap:anywhere]"
              error={problemOf("slug", problem)}
              hint={`${preview} · de 3 a 40 letras minúsculas, números e hífens, único entre todas as lojas.`}
              id="public-slug"
              label="Endereço"
              maxLength={40}
              onChange={handleSlug}
              spellCheck={false}
              value={draft.slug}
            />
            <ProductTextAreaField
              error={problemOf("description", problem)}
              hint={`${MAX_PUBLIC_DESCRIPTION - draft.description.length} caracteres restantes.`}
              id="public-description"
              label="Descrição"
              maxLength={MAX_PUBLIC_DESCRIPTION}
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
              onChange={handleWhatsapp}
              optional
              placeholder="11 91234-5678"
              value={draft.whatsapp}
            />
            <ProductTextField
              autoCapitalize="none"
              error={problemOf("instagram", problem)}
              id="public-instagram"
              label="Instagram"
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
                aria-disabled={reasonId !== undefined || undefined}
                disabled={props.pending}
                size="xl"
                type="submit"
              >
                {props.pending ? "Salvando…" : saveLabel}
              </Button>
              {reasonId === SAVE_REASON_ID ? (
                <p
                  className="text-muted-foreground text-support"
                  id={SAVE_REASON_ID}
                >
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
          {VISIBILITY_TEXT[props.visibility]}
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
          <p className="text-muted-foreground text-support">
            Salve o perfil para poder ligar o catálogo.
          </p>
        )}
        {props.changed && profile ? (
          <p
            className="text-muted-foreground text-support"
            id={SWITCH_REASON_ID}
          >
            Salve o perfil antes de ligar ou desligar o catálogo.
          </p>
        ) : null}
        {address && props.visibility === "live" ? (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
            <TextLink href={address} rel="noopener noreferrer" target="_blank">
              Abrir o catálogo
              <NewTabHint />
            </TextLink>
            <span className="text-muted-foreground text-support [overflow-wrap:anywhere]">
              {address}
            </span>
          </p>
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

interface ProductRowProps {
  onToggle: (productId: string, show: boolean) => void;
  pending: boolean;
  product: ProductReadModel;
  reasonId: string | undefined;
  shown: boolean;
}

function ProductRow({
  onToggle,
  pending,
  product,
  reasonId,
  shown,
}: ProductRowProps) {
  const handleClick = useCallback(() => {
    if (reasonId === undefined) {
      onToggle(product.id, !shown);
    }
  }, [onToggle, product.id, reasonId, shown]);
  return (
    <li className="grid justify-items-start gap-2 py-3 min-[30rem]:flex min-[30rem]:items-center min-[30rem]:justify-between min-[30rem]:gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium [overflow-wrap:anywhere]">
          {product.name}
        </span>
        {shown ? <Badge>No catálogo</Badge> : null}
      </div>
      <Button
        aria-describedby={reasonId}
        aria-disabled={reasonId !== undefined || undefined}
        aria-pressed={shown}
        disabled={pending}
        onClick={handleClick}
        size="sm"
        type="button"
        variant="outline"
      >
        {shown ? "Tirar do catálogo" : "Mostrar no catálogo"}
      </Button>
    </li>
  );
}

interface ProductsCardProps {
  feedback: ActionFeedback;
  onChange: (productIds: string[], show: boolean) => void;
  online: boolean;
  pending: boolean;
  planBlocks: boolean;
  products: ProductReadModel[];
  shown: ReadonlySet<string>;
}

export function ProductsCard(props: ProductsCardProps) {
  const { onChange, products, shown } = props;
  const shownCount = products.filter((product) => shown.has(product.id)).length;
  const [query, setQuery] = useState("");
  const found = filterByName(products, query);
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
        action={
          <div className="flex flex-wrap gap-3">
            <Button
              aria-describedby={showAllReason}
              aria-disabled={showAllReason !== undefined || undefined}
              disabled={
                props.pending || (allShown && showAllReason === undefined)
              }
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
          <p className="text-muted-foreground text-support">
            {formatQuantity(shownCount)} de {formatQuantity(products.length)}{" "}
            produtos ativos escolhidos. Produto arquivado ou removido sai do
            catálogo sozinho.
          </p>
          <p className="text-muted-foreground text-support">
            Custo, estoque e SKU nunca aparecem no catálogo.
          </p>
          <ActionMessages {...props.feedback} />
        </div>
        {products.length === 0 ? (
          <p>Você ainda não tem produtos ativos.</p>
        ) : (
          <>
            <ProductSearch onChange={setQuery} value={query} />
            {/* "Mostrar todos" and "Tirar todos" keep acting on every active product, not on the search */}
            {query.trim() !== "" && found.length > 0 ? (
              <p
                aria-live="polite"
                className="text-muted-foreground text-support"
              >
                {listCountText(found.length, products.length, query, [
                  "produto",
                  "produtos",
                ])}
              </p>
            ) : null}
          </>
        )}
        {products.length > 0 && found.length === 0 ? (
          <p className="px-4 text-center text-muted-foreground" role="status">
            Nenhum produto com “{query.trim()}”.
          </p>
        ) : null}
        {found.length > 0 ? (
          <ul
            aria-label="Produtos do catálogo"
            className="divide-y divide-border"
          >
            {page.items.map((product) => {
              const isShown = shown.has(product.id);
              return (
                <ProductRow
                  key={product.id}
                  onToggle={handleToggle}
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
            listLabel="Produtos do catálogo"
            onClick={page.loadMore}
            shown={page.items.length}
          />
        ) : null}
      </BlockPanel>
    </Block>
  );
}
