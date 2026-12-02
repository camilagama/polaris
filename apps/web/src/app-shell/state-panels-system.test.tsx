import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfflineAccessExpiredView } from "../offline/runtime/offline-access-expired";
import type { RuntimeSnapshot } from "../offline/runtime/offline-runtime";
import { EntryScreen } from "../sign-in/entry-ui";
import { ErrorBoundary } from "./error-boundary";
import { NotFoundPage } from "./not-found-page";
import { StatePanel } from "./state-panel";
import { StoreMenu } from "./store-card";

const noop = () => undefined;

const LOGOUT = {
  blocked: null,
  busy: false,
  message: null,
  start: noop,
} as unknown as Parameters<typeof StoreMenu>[0]["logout"];

const expired = (
  overrides: Partial<RuntimeSnapshot> = {}
): RuntimeSnapshot => ({
  bootstrapped: false,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: "2026-10-17T12:00:00.000Z",
  legalAcceptanceRequired: false,
  online: true,
  organizationClosed: false,
  phase: "expired",
  reason: "offline_access_expired",
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
  ...overrides,
});

const failedBoundary = () => {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = { chunkFailed: false, failed: true };
  return renderToStaticMarkup(boundary.render() as never);
};

const H1_FOCUSABLE = /<h1[^>]*tabindex="-1"[^>]*>/;
const H1_NO_OUTLINE = /<h1[^>]*outline-none/;
const H1_ALIGN_START = /<h1[^>]*items-start/;
const H1_ALIGN_CENTER = /<h1[^>]*items-center/;
const SECTION_FOCUSABLE = /<section[^>]*tabindex/;
const NOT_FOUND_ACTION = /<a[^>]*h-ctl-xl[^>]*max-md:w-full[^>]*href="\/"/;
const RETRY_ACTION =
  /<button[^>]*h-ctl-xl[^>]*max-md:w-full[^>]*>Tentar novamente/;
const RENEW_ACTION = /<button[^>]*h-ctl-xl[^>]*max-md:w-full[^>]*>Tentar agora/;
const ADDRESS_LINE =
  /<p[^>]*truncate[^>]*><code[^>]*>\/categoria-com-um-nome-muito-comprido\/ab<\/code><\/p>/;
const SALE_WARNING =
  /<p class="text-foreground">A venda que você estava montando não foi guardada\./;

describe("the panel of state: the same finish in every screen of the system", () => {
  it("does not put a ring around the whole block: the focus goes to the title", () => {
    const html = renderToStaticMarkup(
      <StatePanel role="alert" tabIndex={-1} title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    expect(html).toMatch(H1_FOCUSABLE);
    expect(html).toMatch(H1_NO_OUTLINE);
    expect(html).not.toContain("focus-ring");
    expect(html).not.toMatch(SECTION_FOCUSABLE);
  });

  it("aligns the 18 px icon with the first line of the title", () => {
    const html = renderToStaticMarkup(
      <StatePanel icon={<svg />} title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    expect(html).toMatch(H1_ALIGN_START);
    expect(html).not.toMatch(H1_ALIGN_CENTER);
    expect(html).toContain(
      '<span class="mt-1.5 shrink-0 [&amp;&gt;svg]:size-4.5"><svg>'
    );
  });

  it("draws the main action of the 404, of the failure and of the access that expired at 44 px and the whole width on the phone", () => {
    expect(renderToStaticMarkup(<NotFoundPage pathname="/nada" />)).toMatch(
      NOT_FOUND_ACTION
    );
    expect(failedBoundary()).toMatch(RETRY_ACTION);
    expect(
      renderToStaticMarkup(
        <OfflineAccessExpiredView onRetry={noop} snapshot={expired()} />
      )
    ).toMatch(RENEW_ACTION);
  });

  it("says the 404 in one sentence and keeps the address on a line of its own, cut with an ellipsis", () => {
    const html = renderToStaticMarkup(
      <NotFoundPage pathname="/categoria-com-um-nome-muito-comprido/ab" />
    );
    expect(html).toContain("Esta página não existe.");
    expect(html).not.toContain("não existe no Polaris");
    expect(html).toMatch(ADDRESS_LINE);
    expect(html).not.toContain("title=");
    expect(html).not.toContain("break-all");
    expect(html).not.toContain("<svg");
  });

  it("names the failure of a screen once, and tells only what to do", () => {
    const html = failedBoundary();
    expect(html).toContain("Esta tela não abriu");
    expect(html).toContain("Se continuar, recarregue a página.");
    expect(html).not.toContain("Não foi possível exibir esta tela");
    expect(html).not.toContain("Tente novamente;");
  });

  it("gives the loss warning of the access that ended the color of the text, and the rest stays muted", () => {
    const html = renderToStaticMarkup(
      <OfflineAccessExpiredView
        snapshot={expired({ expiredWhileOpen: true })}
      />
    );
    expect(html).toMatch(SALE_WARNING);
    expect(html).not.toMatch(SECTION_FOCUSABLE);
  });
});

describe("the menu of the account with no store read", () => {
  it("keeps only the circle with the initial, and the e-mail stays in the name of the button and inside the menu", () => {
    const html = renderToStaticMarkup(
      <StoreMenu
        email="maria.souza@exemplo.com"
        logout={LOGOUT}
        organization={null}
        trigger={{ current: null }}
      />
    );
    expect(html).toContain('data-initials="MS"');
    expect(html).toContain("Loja, conta e ajuda: maria.souza@exemplo.com");
    const button = html.slice(
      html.indexOf("<button"),
      html.indexOf("</button>")
    );
    expect(button).not.toContain("md:block");
    expect(button).not.toContain("maria.souza@exemplo.com</span>");
  });
});

describe("the card of the entry, of the acceptance and of the first access", () => {
  it("sits at the same distance from the top on a desktop, the legal text aside", () => {
    const top = (width: "narrow" | "reading" | "wide") =>
      renderToStaticMarkup(
        <EntryScreen title="Titulo" width={width}>
          Texto.
        </EntryScreen>
      );
    expect(top("narrow")).toContain("md:pt-24");
    expect(top("wide")).toContain("md:pt-24");
    expect(top("reading")).not.toContain("md:pt-24");
  });
});
