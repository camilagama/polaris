import { describeError } from "@polaris/observability/wide-event";
import type { AdminOrganizationPage } from "@polaris/db/admin-diagnostics-repository";
import type {
  PlatformIdentity,
  PlatformPrincipal,
} from "@polaris/db/platform-principal-repository";
import { IncompletePlanCatalogError } from "@polaris/domain/billing/entitlements";
import {
  buildOrganizationDiagnostics,
  type RawDiagnostics,
} from "@polaris/domain/admin/organization-diagnostics";
import {
  hasPlatformCapability,
  type PlatformCapability,
  platformCapabilitiesForRole,
} from "@polaris/domain/admin/platform-capabilities";
import { isUuid } from "@polaris/domain/ids/uuid";
import { defaultCacheControl, securityHeaders } from "@polaris/http-security";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { type AccessClaims, AccessJwtError } from "./access-jwt";
import { MAX_QUERY_LENGTH } from "../ui/search-limits";
import { hasControlCharacter } from "./control-character";
import {
  type ActivationFunnelDependencies,
  activationFunnelRoutes,
} from "./activation-funnel-routes";
import {
  type AccessLogDependencies,
  accessLogRoutes,
} from "./access-log-routes";
import type { PlatformAssetsBucket } from "./entry-art-manifest";
import {
  type EntryArtDependencies,
  entryArtRoutes,
  isEntryArtImagePath,
} from "./entry-art-routes";
import { type IncidentDependencies, incidentRoutes } from "./incident-routes";
import { type PrivacyDependencies, privacyRoutes } from "./privacy-routes";
import {
  type ProviderCommandDependencies,
  providerCommandRoutes,
} from "./provider-command-routes";
import {
  type RefundWindowDependencies,
  refundWindowRoutes,
} from "./refund-window-routes";
import { MAX_ID_LENGTH } from "./route-guards";
import { type SupportDependencies, supportRoutes } from "./support-routes";
import {
  type AdminPage,
  type AdminPageAssets,
  createAdminPage,
  SCREENS,
  screenOfPath,
} from "./ui/page";

/**
 * The Admin app's HTTP surface (plan PR92 to PR94, ADR 0070). Cloudflare Access
 * sits in front, but the Worker does not rely on that: every request to the API
 * carries a signed token that is verified here, the subject must be a platform
 * principal the database knows and has not disabled, and each route asks for a
 * named capability. Nothing is trusted from a header that only claims an identity.
 */

export interface AdminBindings {
  /** `staging` or `production` (per environment in `wrangler.jsonc`); labels the `environment` of every log event. */
  POLARIS_ENVIRONMENT?: string;
  ACCESS_AUDIENCE?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ADMIN_HYPERDRIVE?: { connectionString: string };
  /** The billing role's login: the only writer of billing, used only for the billing commands (ADR 0073). */
  ADMIN_BILLING_HYPERDRIVE?: { connectionString: string };
  /** The bucket of the platform, for the pictures of the entry screen only (ADR 0108): public content, never a store's. */
  PLATFORM_ASSETS?: PlatformAssetsBucket;
  /**
   * The providers, read only inside the operator's two provider commands (ADR 0105). `ASAAS_API_KEY` and
   * `WOOVI_APP_ID` are secrets of the Worker; the base URLs and the refund switch are variables of each environment
   * (the sandboxes in staging). The webhook secrets never come here.
   */
  ASAAS_API_KEY?: string;
  ASAAS_BASE_URL?: string;
  WOOVI_APP_ID?: string;
  WOOVI_BASE_URL?: string;
  WOOVI_REFUND_ENABLED?: string;
}

export interface AdminDependencies {
  /** Verifies the Access token for this deployment (signature, issuer, audience, window, subject). */
  authenticate: (
    token: string,
    bindings: AdminBindings
  ) => Promise<AccessClaims>;
  /** Finds the active platform principal for a verified identity, or null. */
  resolvePrincipal: (
    identity: PlatformIdentity,
    bindings: AdminBindings
  ) => Promise<PlatformPrincipal | null>;
  /** Organizations a page at a time, and one organization's raw figures (counts, dates and states only). */
  organizations: {
    diagnostics: (
      organizationId: string,
      bindings: AdminBindings
    ) => Promise<RawDiagnostics | null>;
    list: (
      input: { after: string | null; limit: number; query: string | null },
      bindings: AdminBindings
    ) => Promise<AdminOrganizationPage>;
  };
  /** The record of access to the application, read for a court order (ADR 0092). */
  accessLog: AccessLogDependencies;
  /** The activation funnel of the stores, aggregate and audited (corte 2.4, ADR 0071 amended). */
  activationFunnel: ActivationFunnelDependencies;
  /** The pictures of the entry screen: content of the platform, read by every visitor (ADR 0108). */
  entryArt: EntryArtDependencies;
  /** Operational incidents (dead letters, outbox events past the attempt cap) and the retry of a dead event (ADR 0085). */
  incidents: IncidentDependencies;
  /** The workflow of a privacy request (ADR 0077). */
  privacy: PrivacyDependencies;
  /** The operator's provider commands: cancel the renewal and refund the period in force (ADR 0105). */
  providerCommands: ProviderCommandDependencies;
  /** The window of the right of withdrawal of one store, read under an open case and audited (ADR 0104, decisions 8 and 10). */
  refundWindow: RefundWindowDependencies;
  /** Support cases, temporary tenant access, the masked read and the reveal (ADR 0072). */
  support: SupportDependencies;
  /** Diagnostics for the operator's logs: a stable code, never the token or the e-mail. */
  report: (event: string, fields?: Record<string, string>) => void;
}

export interface AdminEnv {
  Bindings: AdminBindings;
  Variables: { principal: PlatformPrincipal };
}

const ACCESS_HEADER = "cf-access-jwt-assertion";
/** The routes of the screens (corte admin-v2, Parte 1); the handler takes only the paths `screenOfPath` names. */
export const SCREEN_ROUTES = [
  "/",
  "/lojas",
  "/lojas/:organizationId",
  "/casos",
  "/casos/:caseId",
  "/configuracoes",
  "/funil",
  "/imagens-da-entrada",
  "/incidentes",
  "/incidentes/:incidentId",
  "/registro",
  "/privacidade",
  "/privacidade/:caseId",
  "/retencoes",
] as const;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;

const PROFILE_HEADERS = {
  admin: Object.entries(securityHeaders("admin")),
  "admin-document": Object.entries(securityHeaders("admin-document")),
} as const;
/** The inert policy with `sandbox`, for the answer that carries image bytes. */
const IMAGE_POLICY = securityHeaders("public-media")["Content-Security-Policy"];

/**
 * The headers of every answer of the Admin come from the shared module (ADR 0090), and nothing here is cacheable.
 * The screens (the GET paths `screenOfPath` names), their script and their sheet get the document profile; everything
 * else, the API, `/health` and any 404 included, keeps the inert `admin` one.
 */
function securityHeadersMiddleware(
  page: (() => Promise<AdminPage>) | null
): MiddlewareHandler {
  return async (context, next) => {
    await next();
    const document =
      page !== null &&
      context.req.method === "GET" &&
      (await page()).isDocumentPath(context.req.path);
    const profile = document ? "admin-document" : "admin";
    for (const [name, value] of PROFILE_HEADERS[profile]) {
      context.header(name, value);
    }
    const cacheControl = defaultCacheControl(profile);
    if (cacheControl !== null) {
      context.header("Cache-Control", cacheControl);
    }
    if (isEntryArtImagePath(context.req.path)) {
      context.header("Content-Security-Policy", IMAGE_POLICY);
      context.header("Cache-Control", "private, no-store");
    }
  };
}

interface Refusal {
  body: { error: string };
  status: 401 | 403 | 503;
}

/** Verifies the Access token and turns what is wrong with it into the answer to give. */
async function verifiedIdentity(
  dependencies: AdminDependencies,
  token: string,
  bindings: AdminBindings
): Promise<AccessClaims | Refusal> {
  try {
    return await dependencies.authenticate(token, bindings);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "admin_not_configured") {
      dependencies.report("admin_not_configured");
      return { body: { error: "admin_not_configured" }, status: 503 };
    }
    const rejected = error instanceof AccessJwtError;
    dependencies.report("access_token_rejected", {
      reason: rejected ? error.code : "unavailable",
    });
    return rejected
      ? { body: { error: "unauthenticated" }, status: 401 }
      : { body: { error: "unavailable" }, status: 503 };
  }
}

async function knownPrincipal(
  dependencies: AdminDependencies,
  claims: AccessClaims,
  bindings: AdminBindings
): Promise<PlatformPrincipal | Refusal> {
  try {
    const principal = await dependencies.resolvePrincipal(
      { email: claims.email, issuer: claims.issuer, subject: claims.subject },
      bindings
    );
    if (principal) {
      return principal;
    }
    // a valid login that is not an operator: no hint about why
    dependencies.report("not_a_platform_principal");
    return { body: { error: "forbidden" }, status: 403 };
  } catch {
    dependencies.report("principal_lookup_failed");
    return { body: { error: "unavailable" }, status: 503 };
  }
}

function isRefusal(value: object): value is Refusal {
  return "status" in value && "body" in value;
}

function configured(bindings: AdminBindings): boolean {
  return Boolean(
    bindings.ACCESS_AUDIENCE &&
      bindings.ACCESS_TEAM_DOMAIN &&
      bindings.ADMIN_HYPERDRIVE
  );
}

function authentication(
  dependencies: AdminDependencies
): MiddlewareHandler<AdminEnv> {
  return async (context, next) => {
    const bindings = context.env;
    if (!configured(bindings)) {
      // never run without verification because something is not configured
      dependencies.report("admin_not_configured");
      return context.json({ error: "admin_not_configured" }, 503);
    }
    const token = context.req.header(ACCESS_HEADER);
    if (!token) {
      return context.json({ error: "unauthenticated" }, 401);
    }
    const claims = await verifiedIdentity(dependencies, token, bindings);
    if (isRefusal(claims)) {
      return context.json(claims.body, claims.status);
    }
    const principal = await knownPrincipal(dependencies, claims, bindings);
    if (isRefusal(principal)) {
      return context.json(principal.body, principal.status);
    }
    context.set("principal", principal);
    await next();
  };
}

/** A route's one question: does the principal's role hold this named capability. */
function requireCapability(
  capability: PlatformCapability
): MiddlewareHandler<AdminEnv> {
  return async (context, next) => {
    if (!hasPlatformCapability(context.get("principal").role, capability)) {
      return context.json({ error: "forbidden" }, 403);
    }
    await next();
  };
}

/**
 * The app. `pageAssets` are the operator's page files (built from apps/admin/ui); without them, as in the route tests,
 * there is no page and every path but the API and `/health` is a 404.
 */
export function createAdminApp(
  dependencies: AdminDependencies,
  pageAssets: AdminPageAssets | null = null
) {
  const app = new Hono<AdminEnv>();
  const page = pageAssets === null ? null : createAdminPage(pageAssets);
  app.use("*", securityHeadersMiddleware(page));

  // answers without a login so a deployment can be checked; says nothing about the platform
  app.get("/health", (context) => context.json({ status: "ok" }));

  if (page !== null) {
    // the pages and their files pass the same verification as the API: without an operator's token, a 401 and no HTML
    const screen = async (context: Context<AdminEnv>) => {
      const found = screenOfPath(context.req.path);
      if (found === null) {
        return context.json({ error: "not_found" }, 404);
      }
      const { role } = context.get("principal");
      const forbidden = !hasPlatformCapability(
        role,
        SCREENS[found.screen].capability
      );
      const store = context.req.query("loja") ?? "";
      const body = (await page()).render({
        ...(context.req.query("acao") === "purge"
          ? { action: "purge" as const }
          : {}),
        capabilities: platformCapabilitiesForRole(role),
        environment: context.env.POLARIS_ENVIRONMENT,
        forbidden,
        id: found.id,
        listState:
          context.req.query("estado") === "fechados" ? "fechados" : "abertos",
        screen: found.screen,
        store:
          isUuid(store) && found.screen !== "registro"
            ? store.toLowerCase()
            : null,
      });
      return context.html(body, forbidden ? 403 : 200);
    };
    for (const path of SCREEN_ROUTES) {
      app.get(path, authentication(dependencies), screen);
    }
    app.get("/ui/:file", authentication(dependencies), async (context) => {
      const file = (await page()).file(context.req.path);
      if (file === null) {
        return context.json({ error: "not_found" }, 404);
      }
      return context.body(file.body, 200, { "Content-Type": file.type });
    });
  }

  const api = new Hono<AdminEnv>();
  api.use("*", authentication(dependencies));
  api.get("/whoami", requireCapability("platform:read"), (context) => {
    const principal = context.get("principal");
    return context.json({
      capabilities: platformCapabilitiesForRole(principal.role),
      principal: {
        emailSnapshot: principal.emailSnapshot,
        id: principal.id,
        role: principal.role,
      },
    });
  });
  api.get(
    "/organizations",
    requireCapability("organization:diagnose"),
    async (context) => {
      const query = context.req.query("query") ?? null;
      const after = context.req.query("after") ?? null;
      const limit = Number(context.req.query("limit") ?? DEFAULT_PAGE_SIZE);
      if (
        hasControlCharacter(query ?? "") ||
        hasControlCharacter(after ?? "") ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_PAGE_SIZE ||
        (query?.length ?? 0) > MAX_QUERY_LENGTH ||
        (after?.length ?? 0) > MAX_ID_LENGTH
      ) {
        return context.json({ error: "invalid_request" }, 400);
      }
      return context.json(
        await dependencies.organizations.list(
          { after, limit, query },
          context.env
        )
      );
    }
  );
  api.get(
    "/organizations/:organizationId/diagnostics",
    requireCapability("organization:diagnose"),
    async (context) => {
      const organizationId = context.req.param("organizationId");
      if (
        organizationId.length > MAX_ID_LENGTH ||
        hasControlCharacter(organizationId)
      ) {
        return context.json({ error: "not_found" }, 404);
      }
      const raw = await dependencies.organizations.diagnostics(
        organizationId,
        context.env
      );
      if (!raw) {
        return context.json({ error: "not_found" }, 404);
      }
      try {
        return context.json(buildOrganizationDiagnostics(raw));
      } catch (error: unknown) {
        if (!(error instanceof IncompletePlanCatalogError)) {
          throw error;
        }
        // the product fails closed on a damaged plan catalog; the operator is told why, not left with a blank 500
        dependencies.report("plan_catalog_incomplete");
        return context.json({ error: "plan_catalog_incomplete" }, 503);
      }
    }
  );
  api.route(
    "/",
    activationFunnelRoutes(
      dependencies.activationFunnel,
      requireCapability,
      dependencies.report
    )
  );
  api.route(
    "/",
    supportRoutes(dependencies.support, requireCapability, dependencies.report)
  );
  api.route(
    "/",
    refundWindowRoutes(
      dependencies.refundWindow,
      requireCapability,
      dependencies.report
    )
  );
  api.route(
    "/",
    providerCommandRoutes(
      dependencies.providerCommands,
      requireCapability,
      dependencies.report
    )
  );
  api.route(
    "/",
    privacyRoutes(dependencies.privacy, requireCapability, dependencies.report)
  );
  api.route(
    "/",
    incidentRoutes(
      dependencies.incidents,
      requireCapability,
      dependencies.report
    )
  );
  api.route(
    "/",
    accessLogRoutes(
      dependencies.accessLog,
      requireCapability,
      dependencies.report
    )
  );
  api.route(
    "/",
    entryArtRoutes(
      dependencies.entryArt,
      requireCapability,
      dependencies.report
    )
  );
  app.route("/api", api);

  app.notFound((context) => context.json({ error: "not_found" }, 404));
  app.onError((error, context) => {
    dependencies.report("admin_error", describeError(error));
    return context.json({ error: "internal_error" }, 500);
  });
  return app;
}
