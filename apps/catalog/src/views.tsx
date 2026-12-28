import type {
  PublicCatalogPage,
  PublicCatalogProduct,
  PublicCatalogProfile,
} from "@polaris/db/public-catalog-reader";
import {
  createLink,
  Link,
  rootRouteId,
  useHydrated,
  useMatch,
  useRouterState,
} from "@tanstack/react-router";
import {
  type ComponentProps,
  type ReactNode,
  type UIEvent,
  useState,
} from "react";
import {
  instagramLink,
  noPriceLabel,
  priceParts,
  productQuestion,
  whatsappLink,
} from "./format";
import {
  ChevronLeftIcon,
  ImageIcon,
  InstagramIcon,
  WhatsAppIcon,
} from "./icons";
import { parseUuid } from "./input";
import { NewTabHint } from "./new-tab-hint";
import { mediaPath, normalizeOrigin, productPath } from "./seo";

/**
 * What the four public pages (store, product, home, not found) put on the screen, apart from the routes
 * that load the data, so a test renders them without a database. Plain CSS classes of styles.css only:
 * no style attribute, no HTML injected from a string (ADR 0103, condition 7).
 */

/** The footer's link, from the root route's loader: null when the address is not configured or not valid. */
export function useFooterHref(): string | null {
  return (
    useMatch({
      from: rootRouteId,
      select: (match) => match.loaderData?.footerHref ?? null,
      shouldThrow: false,
    }) ?? null
  );
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** On the entry of a product opened from the list: the cursor of the page of the list it was on. */
    listAfter?: string;
  }
}

/**
 * The page of the list the product on screen was opened from, undefined for the first one. It lives in the
 * history entry, not in the address: the address is what gets shared, and the server answers it the same
 * for everybody. Read only after hydration, because the server cannot see the entry and the first render
 * has to match its page.
 */
export function useListCursor(): string | undefined {
  const hydrated = useHydrated();
  // the resolved location, because the product stays on screen while the store loads
  const kept = useRouterState({
    select: (state) =>
      (state.resolvedLocation ?? state.location).state.listAfter,
  });
  return (hydrated ? parseUuid(kept) : null) ?? undefined;
}

/**
 * For a link that never leads to the page on screen, although the router may take it as active and announce it
 * as "current page": the address of the store is the start of the product's and of its later pages', and while
 * a page of the list loads the address is already the new one. `activeOptions` does not cover that load and
 * `activeProps` cannot remove aria-current, so the anchor drops it.
 */
const OtherPageLink = createLink(function OtherPageAnchor({
  "aria-current": _current,
  ...props
}: ComponentProps<"a">) {
  return <a {...props} />;
});

/** Focusable by script only, so the visitor lands on it after a change of page (focus-title.ts). */
function PageTitle({ children }: { children: string }) {
  return <h1 tabIndex={-1}>{children}</h1>;
}

/** On every page, for every store: nothing in the profile, the database or the API switches it off. */
function Footer({ href }: { href: string | null }) {
  return (
    <footer className="foot">
      <span>
        Catálogo feito com{" "}
        {href ? (
          <a href={href} referrerPolicy="no-referrer" rel="noopener noreferrer">
            Polaris
          </a>
        ) : (
          "Polaris"
        )}
      </span>
    </footer>
  );
}

function StoreContacts({ profile }: { profile: PublicCatalogProfile }) {
  const whatsapp = profile.whatsapp ? whatsappLink(profile.whatsapp) : null;
  if (!(whatsapp || profile.instagram)) {
    return null;
  }
  return (
    <p className="contacts">
      {whatsapp ? (
        <a
          className="btn btn-sm"
          href={whatsapp}
          rel="noopener noreferrer"
          target="_blank"
        >
          <WhatsAppIcon /> WhatsApp
          <NewTabHint />
        </a>
      ) : null}
      {profile.instagram ? (
        <a
          className="btn btn-sm"
          href={instagramLink(profile.instagram)}
          rel="noopener noreferrer"
          target="_blank"
        >
          <InstagramIcon /> Instagram
          <NewTabHint />
        </a>
      ) : null}
    </p>
  );
}

export function StoreView({
  after,
  footerHref,
  page,
  profile,
  slug,
}: {
  /** The cursor of the page being shown: set from the second page on, when the first products are no longer on screen. */
  after?: string;
  footerHref: string | null;
  page: PublicCatalogPage;
  profile: PublicCatalogProfile;
  slug: string;
}) {
  return (
    <main className="page">
      <header className="store-header">
        <PageTitle>{profile.name}</PageTitle>
        {profile.description ? <p>{profile.description}</p> : null}
        <StoreContacts profile={profile} />
      </header>
      {page.products.length === 0 ? (
        <p className="empty">Ainda não há produtos neste catálogo.</p>
      ) : (
        <ul className="grid">
          {page.products.map((product) => (
            <li key={product.id}>
              <Link
                className="card"
                params={{ productId: product.id, slug }}
                {...(after === undefined
                  ? {}
                  : { state: { listAfter: after } })}
                to="/$slug/p/$productId"
              >
                <span className="card-media">
                  {product.coverAssetId ? (
                    <img
                      alt=""
                      className="card-image"
                      height={320}
                      loading="lazy"
                      src={mediaPath(
                        slug,
                        product.id,
                        product.coverAssetId,
                        320
                      )}
                      width={320}
                    />
                  ) : (
                    <span aria-hidden="true" className="card-image-empty">
                      <ImageIcon />
                    </span>
                  )}
                </span>
                <span className="card-name">{product.name}</span>
                <span className="card-price">
                  {product.priceFrom ? (
                    <>
                      a partir de <Price value={product.priceFrom} />
                    </>
                  ) : (
                    <span className="unknown">{noPriceLabel(profile)}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {page.next || after ? (
        <nav className="more">
          {after ? (
            <OtherPageLink className="btn" params={{ slug }} to="/$slug">
              Voltar ao início
            </OtherPageLink>
          ) : null}
          {page.next ? (
            <OtherPageLink
              className="btn"
              params={{ slug }}
              search={{ after: page.next }}
              to="/$slug"
            >
              Próxima página
            </OtherPageLink>
          ) : null}
        </nav>
      ) : null}
      <Footer href={footerHref} />
    </main>
  );
}

function Price({ value }: { value: string }) {
  const parts = priceParts(value);
  return (
    <strong className="price">
      {parts ? (
        <>
          <small className="currency">{parts.symbol}</small>
          {parts.whole}
          <small className="cents">{parts.cents}</small>
        </>
      ) : (
        value
      )}
    </strong>
  );
}

function photoAlt(name: string, index: number, total: number): string {
  return total > 1
    ? `${name}, foto ${index + 1} de ${total}`
    : `Foto de ${name}`;
}

/** The first letter of the name, for the neutral block of a product with no photo; empty when the name has none to show. */
function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase("pt-BR") ?? "";
}

/**
 * The photos of the product. On a phone they are a strip that scrolls sideways and only the edge of the next one
 * shows, so the count under it ("1 de 4") says there are more and where the visitor is; from 560 px on they are a
 * grid and the count is hidden by the stylesheet.
 */
function Gallery({
  media,
  name,
  productId,
  slug,
}: {
  media: PublicCatalogProduct["media"];
  name: string;
  productId: string;
  slug: string;
}) {
  const [current, setCurrent] = useState(0);
  const total = media.length;
  const follow = (event: UIEvent<HTMLElement>) => {
    const strip = event.currentTarget;
    const [first, second] = [strip.children[0], strip.children[1]];
    if (!(first instanceof HTMLElement && second instanceof HTMLElement)) {
      return;
    }
    const step = second.offsetLeft - first.offsetLeft;
    if (step > 0) {
      setCurrent(Math.min(total - 1, Math.round(strip.scrollLeft / step)));
    }
  };
  return (
    <>
      <section
        aria-label="Fotos do produto"
        className="gallery"
        onScroll={total > 1 ? follow : undefined}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the strip scrolls sideways on a phone; without focus a keyboard (Safari does not focus a scroller by itself) cannot reach the other photos
        tabIndex={0}
      >
        {media.map((image, index) => (
          <img
            alt={photoAlt(name, index, total)}
            height={image.height}
            key={image.assetId}
            loading={index === 0 ? "eager" : "lazy"}
            src={mediaPath(slug, productId, image.assetId, 640)}
            width={image.width}
          />
        ))}
      </section>
      {total > 1 ? (
        // the alt text of each photo already says "foto N de M"; the count is for the eyes
        <p aria-hidden="true" className="gallery-count">
          {current + 1} de {total}
        </p>
      ) : null}
    </>
  );
}

function askChannel(profile: PublicCatalogProfile, question: string | null) {
  if (question) {
    return {
      href: question,
      icon: <WhatsAppIcon />,
      label: "Perguntar no WhatsApp",
    };
  }
  if (profile.instagram) {
    return {
      href: instagramLink(profile.instagram),
      icon: <InstagramIcon />,
      label: "Ver no Instagram",
    };
  }
  return null;
}

/**
 * Where the visitor goes to ask: the WhatsApp of the store with the question already written, or, without one, the
 * Instagram. One link, so a store gets one primary button and the page has one new-tab link of this kind to keep.
 */
function AskButton({
  profile,
  question,
}: {
  profile: PublicCatalogProfile;
  question: string | null;
}) {
  const channel = askChannel(profile, question);
  if (!channel) {
    return null;
  }
  return (
    <div className="ask">
      <a
        className="btn btn-primary"
        href={channel.href}
        rel="noopener noreferrer"
        target="_blank"
      >
        {channel.icon} {channel.label}
        <NewTabHint />
      </a>
    </div>
  );
}

export function ProductView({
  after,
  footerHref,
  origin,
  product,
  profile,
  slug,
}: {
  /** The page of the list the store button goes back to; absent, the first. */
  after?: string;
  footerHref: string | null;
  origin: string;
  product: PublicCatalogProduct;
  profile: PublicCatalogProfile;
  slug: string;
}) {
  const ask = profile.whatsapp
    ? whatsappLink(
        profile.whatsapp,
        productQuestion(
          product.name,
          `${normalizeOrigin(origin)}${productPath(slug, product.id)}`
        )
      )
    : null;
  const [only] = product.variants;
  // one variant with no label is a product with no variation: the price alone, no list with a single "Único"
  const single = product.variants.length === 1 && only?.label === null;
  const initial = initialOf(product.name);
  return (
    <main className="page product">
      <nav className="crumbs">
        <OtherPageLink
          className="btn btn-sm"
          params={{ slug }}
          {...(after === undefined ? {} : { search: { after } })}
          to="/$slug"
        >
          <ChevronLeftIcon /> <span>{profile.name}</span>
        </OtherPageLink>
      </nav>
      {product.media.length > 0 ? (
        <Gallery
          media={product.media}
          name={product.name}
          productId={product.id}
          slug={slug}
        />
      ) : (
        <div aria-hidden="true" className="photo-empty">
          {initial ? <span>{initial}</span> : <ImageIcon />}
        </div>
      )}
      <div className="product-info">
        <PageTitle>{product.name}</PageTitle>
        {product.description ? <p>{product.description}</p> : null}
        {single ? (
          <p className="single-price">
            {only?.price ? (
              <Price value={only.price} />
            ) : (
              <span className="unknown">{noPriceLabel(profile)}</span>
            )}
          </p>
        ) : (
          <ul className="variants">
            {product.variants.map((variant) => (
              <li key={variant.id}>
                <span>{variant.label ?? "Único"}</span>
                {variant.price ? (
                  <Price value={variant.price} />
                ) : (
                  <span className="unknown">{noPriceLabel(profile)}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <AskButton profile={profile} question={ask} />
      </div>
      <Footer href={footerHref} />
    </main>
  );
}

function Notice({
  action,
  children,
  footerHref,
  title,
}: {
  action?: ReactNode;
  children: string;
  footerHref: string | null;
  title: string;
}) {
  return (
    <main className="page">
      <div className="notice">
        <PageTitle>{title}</PageTitle>
        <p>{children}</p>
        {action}
      </div>
      <Footer href={footerHref} />
    </main>
  );
}

export function HomeView({ footerHref }: { footerHref: string | null }) {
  return (
    <Notice footerHref={footerHref} title="Catálogo Polaris">
      Abra o endereço de uma loja para ver o catálogo dela.
    </Notice>
  );
}

export function NotFoundView({ footerHref }: { footerHref: string | null }) {
  return (
    <Notice footerHref={footerHref} title="Página não encontrada">
      Confira o endereço com quem passou o link. Se a loja desligou o catálogo,
      ele volta quando ela ligar de novo.
    </Notice>
  );
}

/**
 * The visitor never sees the error itself: it may name our infrastructure. The way out is to load the same address
 * again: a plain link, so the browser asks the server anew instead of the router reusing what failed.
 */
export function UnavailableView({ footerHref }: { footerHref: string | null }) {
  const here = useRouterState({ select: (state) => state.location.href });
  return (
    <Notice
      action={
        <p className="notice-actions">
          <a className="btn" href={here}>
            Tentar novamente
          </a>
        </p>
      }
      footerHref={footerHref}
      title="Catálogo indisponível"
    >
      Não foi possível carregar esta página agora.
    </Notice>
  );
}
