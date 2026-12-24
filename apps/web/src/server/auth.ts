import { logger } from "@polaris/observability/logger";
import { describeError, isSqlState } from "@polaris/observability/wide-event";
import { authSchema } from "@polaris/db/auth-schema";
import { bumpUserAuthorizationEpoch } from "@polaris/db/authorization-epoch";
import type { createDatabase } from "@polaris/db/client";
import { authSecurityAuditEvents } from "@polaris/db/security-audit-schema";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  APIError,
  createAuthMiddleware,
  getOAuthState,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import type { GoogleOptions } from "better-auth/social-providers";
import {
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENTS,
  type LegalDocumentId,
} from "@polaris/domain/legal/legal-documents";
import { isRecord } from "../lib/is-record";
import { isSafeAuthCallbackPath } from "../lib/return-path";
import {
  createDatabaseLoginLockStore,
  type LoginLockQueryable,
} from "./auth/login-lock";
import { loginLockKey } from "./auth/login-lock-key";
import {
  createDatabasePasswordHashStore,
  createPasswordHasher,
  type PasswordHasher,
  type PasswordHashQueryable,
  type PasswordHashStore,
  usablePasswordPepper,
} from "./auth/password-hash";
import {
  type AuthRequestState,
  newAuthRequestState,
} from "./auth/request-database";
import {
  type AccessLogEvent,
  type AccessLogWriter,
  createDatabaseAccessLogWriter,
  guardAccessLogWriter,
  requestIp,
  requestIpForSessionRow,
} from "./auth/access-log";
import {
  normalizePassword,
  PasswordPolicyError,
  passwordPolicyErrorDetails,
  validateNewPassword,
} from "./auth/password-policy";
import {
  type BackgroundTaskHandler,
  betterAuthSecurityOptions,
} from "./auth/security-options";
import {
  EMAIL_VERIFICATION_TTL_SECONDS,
  isSessionPastAbsoluteExpiration,
  PASSWORD_RESET_TTL_SECONDS,
  SESSION_IDLE_TTL_SECONDS,
  SESSION_REFRESH_INTERVAL_SECONDS,
} from "./auth/session-policy";
import {
  type LegalAcceptanceQueryable,
  recordLegalAcceptance,
} from "./legal-acceptance";
import { safeRequestId } from "./middleware/request-id";
import { logServerError } from "./observability/server-log";

type PolarisDatabase = ReturnType<typeof createDatabase>["db"];

/**
 * The resend of the verification e-mail works only this long after the sign-up (`created_at`), so the purge of the
 * unverified users cannot be postponed forever by resending (ADR 0100, P10).
 */
const EMAIL_VERIFICATION_RESEND_CAP_SECONDS = 72 * 60 * 60;

/** The user is past the cap of the resend: no date is recorded, no e-mail goes out, and the answer does not change. */
class VerificationResendCapError extends Error {
  constructor() {
    super("The verification link was requested after the cap of the resend.");
    this.name = "VerificationResendCapError";
  }
}

export interface AuthSecurityAuditEvent {
  actorId: string | null;
  errorCode:
    | "callback_failed"
    | "invalid_callback"
    | "logout_failed"
    | "provider_error"
    | null;
  eventType:
    | "google_callback_failed"
    | "google_callback_succeeded"
    | "google_login_started"
    | "login_locked"
    | "login_unlocked"
    | "logout_failed"
    | "logout_succeeded"
    | "password_changed"
    | "password_reset_completed"
    | "password_set";
  outcome: "failed" | "started" | "succeeded";
  provider: "google" | null;
  requestId: string;
}

type EmailVerificationSender = NonNullable<
  NonNullable<BetterAuthOptions["emailVerification"]>["sendVerificationEmail"]
>;
type PasswordResetSender = NonNullable<
  NonNullable<BetterAuthOptions["emailAndPassword"]>["sendResetPassword"]
>;

export interface AuthEmailDelivery {
  /** The e-mail to an address that already has an account, when someone signs up with it (in the background). */
  sendExistingAccount?: (input: {
    user: { email: string; id: string };
  }) => Promise<void>;
  sendPasswordReset: PasswordResetSender;
  sendVerificationEmail: EmailVerificationSender;
}
export type AuthSecurityAuditEventWriter = (
  event: AuthSecurityAuditEvent
) => Promise<void>;

/** The writer of `auth_security_audit_event` over the authentication runtime's connection. */
export function databaseAuditEventWriter(
  database: PolarisDatabase
): AuthSecurityAuditEventWriter {
  return async (event) => {
    await database.insert(authSecurityAuditEvents).values(event);
  };
}

/** An audit event of the password flows: no provider and no error, only who and which request. */
export function passwordAuditEvent(
  eventType:
    | "login_locked"
    | "login_unlocked"
    | "password_changed"
    | "password_reset_completed"
    | "password_set",
  actorId: string,
  requestId: string
): AuthSecurityAuditEvent {
  return {
    actorId,
    errorCode: null,
    eventType,
    outcome: "succeeded",
    provider: null,
    requestId,
  };
}
/** Records the acceptance, at sign-up, of the version in force of one legal document. */
type SignUpLegalAcceptanceRecorder = (entry: {
  document: LegalDocumentId;
  userId: string;
}) => Promise<unknown>;
/** Invalidates every offline lease of a user after a security event. */
type AuthorizationEpochBumper = (userId: string) => Promise<void>;
/** Forgets the sign-in lock of an e-mail (a password reset also unlocks, ADR 0100). */
type LoginLockClearer = (email: string) => Promise<void>;
/** Records, by the database clock, until when the link of the verification e-mail about to be sent works (ADR 0100, P10). */
type VerificationLinkRecorder = (userId: string) => Promise<void>;

interface VerificationLinkQueryable {
  query: (
    text: string,
    values: unknown[]
  ) => Promise<{ rowCount: number | null }>;
}

interface CreateBetterAuthOptions {
  /** Appends the record of access (ADR 0092); the default writes through `database`, none without one. */
  accessLogWriter?: AccessLogWriter;
  auditEventWriter?: AuthSecurityAuditEventWriter;
  authorizationEpochBumper?: AuthorizationEpochBumper;
  baseURL: string;
  database?: PolarisDatabase;
  databaseAdapter?: BetterAuthOptions["database"];
  emailDelivery?: AuthEmailDelivery;
  googleProvider?: GoogleOptions;
  /** Records the acceptance given at sign-up; the default writes through `database`, none without one. */
  legalAcceptanceRecorder?: SignUpLegalAcceptanceRecorder;
  /** Forgets the lock after a password reset; the default goes through `database`, none without one. */
  loginLockClearer?: LoginLockClearer;
  /** Hash and check of a password; the default is bcrypt in `database` over the HMAC with `passwordPepper`. */
  passwordHasher?: PasswordHasher;
  /** `AUTH_PASSWORD_PEPPER`: without it (or without a database) every hash and check of a password fails. */
  passwordPepper?: string | undefined;
  plugins?: BetterAuthOptions["plugins"];
  /** A function lets one instance serve many requests, each with its own identifier. */
  requestId?: string | (() => string | undefined);
  /**
   * What the hooks remember between the steps of a request (the actor of a logout, the IPs already recorded). An
   * instance that serves many requests must read it from the request scope (`currentAuthRequestState`); without it,
   * the instance keeps one of its own, which only fits an instance of a single request (tests and gates).
   */
  requestState?: () => AuthRequestState;
  runInBackground?: BackgroundTaskHandler;
  secret: string;
  /** Records the end of the validity of each verification link sent; the default writes through `database`, none without one. */
  verificationLinkRecorder?: VerificationLinkRecorder;
}

type OAuthState = Awaited<ReturnType<typeof getOAuthState>>;

interface AuthHookContext {
  newSession?: { user?: { id?: string } } | undefined;
  returned?: unknown;
  session?: {
    session?: { userId?: string };
    user?: { emailVerified?: boolean; id?: string };
  };
}

interface AuthAuditHookInput {
  body?: unknown;
  capturedLogoutActorId: string | null;
  context: AuthHookContext;
  method?: string;
  oauthState?: OAuthState;
  params?: unknown;
  path: string;
  query?: unknown;
  requestId: string;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function passwordFieldForPath(
  path: string
): "newPassword" | "password" | undefined {
  if (path === "/sign-in/email" || path === "/sign-up/email") {
    return "password";
  }

  if (
    path === "/reset-password" ||
    path === "/change-password" ||
    path === "/set-password"
  ) {
    return "newPassword";
  }

  return undefined;
}

interface PasswordResetVerification {
  expiresAt: Date;
}

interface PasswordResetStore {
  findVerificationValue: (
    identifier: string
  ) => Promise<PasswordResetVerification | null>;
}

type AuthBeforeHookContext = Parameters<typeof getSessionFromCtx>[0];

function passwordResetTokenFromContext(
  context: AuthBeforeHookContext
): string | undefined {
  const body = asRecord(context.body);
  const query = asRecord(context.query);

  if (typeof body?.token === "string") {
    return body.token;
  }

  if (typeof query?.token === "string") {
    return query.token;
  }

  return undefined;
}

async function hasValidPasswordResetToken(
  context: AuthBeforeHookContext
): Promise<boolean> {
  const token = passwordResetTokenFromContext(context);

  if (!token) {
    return false;
  }

  const authContext = context.context as {
    internalAdapter?: PasswordResetStore;
  };
  const verification = await authContext.internalAdapter?.findVerificationValue(
    `reset-password:${token}`
  );

  return Boolean(verification && verification.expiresAt > new Date());
}

async function shouldValidateNewPassword(
  context: AuthBeforeHookContext
): Promise<boolean> {
  if (context.path === "/reset-password") {
    return hasValidPasswordResetToken(context);
  }

  if (context.path === "/change-password" || context.path === "/set-password") {
    return Boolean(await getSessionFromCtx(context));
  }

  return true;
}

function normalizeExistingPasswordField(
  requestBody: Record<string, unknown>,
  field: "currentPassword" | "password"
): void {
  const existingPassword = requestBody[field];

  if (typeof existingPassword !== "string") {
    return;
  }

  try {
    requestBody[field] = normalizePassword(existingPassword);
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      throw passwordPolicyApiError(error);
    }

    throw error;
  }
}
async function normalizeAndValidatePasswordRequest(
  context: AuthBeforeHookContext
): Promise<void> {
  const requestBody = asRecord(context.body);

  if (!requestBody) {
    return;
  }

  if (context.path === "/change-password") {
    normalizeExistingPasswordField(requestBody, "currentPassword");
  }

  if (
    context.path === "/sign-in/email" ||
    context.path === "/verify-password"
  ) {
    normalizeExistingPasswordField(requestBody, "password");
    return;
  }

  const passwordField = passwordFieldForPath(context.path);
  if (!passwordField) {
    return;
  }

  const rawPassword = requestBody[passwordField];
  if (typeof rawPassword !== "string") {
    return;
  }

  if (!(await shouldValidateNewPassword(context))) {
    return;
  }

  try {
    requestBody[passwordField] = validateNewPassword(rawPassword);
  } catch (error) {
    if (error instanceof PasswordPolicyError) {
      throw passwordPolicyApiError(error);
    }

    throw error;
  }
}

const authRedirectFields = [
  "callbackURL",
  "errorCallbackURL",
  "newUserCallbackURL",
  "redirectTo",
] as const;

/**
 * Better Auth only checks that a redirect target is a path of this origin. The app goes further: the
 * target has to be a path of the app (never `/api`, `/rpc`, a host, a scheme or a control character),
 * and the destination carried by the sign-in page in `voltar` has to be a valid return path too.
 * A refusal is a 403 and never a redirect.
 */
function validateAuthRedirectTargets(context: AuthBeforeHookContext): void {
  for (const source of [asRecord(context.body), asRecord(context.query)]) {
    for (const field of authRedirectFields) {
      const target = source?.[field];
      if (target !== undefined && !isSafeAuthCallbackPath(target)) {
        throw APIError.from("FORBIDDEN", {
          code: "invalid_redirect_target",
          message: "The redirect target is not a path of this app.",
        });
      }
    }
  }
}

/**
 * The sign-up carries `legalAcceptance: { terms, privacy }` with the versions in force (ADR 0100,
 * AC-68): without them, or with another version, it is refused before any user is created. The box
 * on the screen is not the proof; this is.
 */
function validateSignUpLegalAcceptance(context: AuthBeforeHookContext): void {
  if (context.path !== "/sign-up/email") {
    return;
  }
  const acceptance = asRecord(asRecord(context.body)?.legalAcceptance);
  const accepted =
    acceptance !== undefined &&
    LEGAL_DOCUMENT_IDS.every(
      (document) => acceptance[document] === LEGAL_DOCUMENTS[document].version
    );
  if (!accepted) {
    throw APIError.from("BAD_REQUEST", {
      code: "legal_acceptance_required",
      message: "Accept the terms of use and the privacy policy in force.",
    });
  }
}

async function validateVerifiedAccountLinkingRequest(
  context: AuthBeforeHookContext
): Promise<void> {
  if (context.path !== "/link-social" && context.path !== "/set-password") {
    return;
  }

  const currentSession = (await getSessionFromCtx(
    context
  )) as unknown as AuthHookContext["session"];
  if (!currentSession?.user?.id) {
    throw APIError.from("UNAUTHORIZED", {
      code: "session_required",
      message: "Sign in before managing linked sign-in methods.",
    });
  }
  if (currentSession.user.emailVerified !== true) {
    throw APIError.from("FORBIDDEN", {
      code: "email_not_verified",
      message: "Verify your email before linking or adding a password.",
    });
  }

  if (context.path === "/link-social") {
    const requestBody = asRecord(context.body);
    if (requestBody?.provider !== "google") {
      throw APIError.from("BAD_REQUEST", {
        code: "provider_not_supported",
        message: "Only Google account linking is supported.",
      });
    }
    if (requestBody.idToken !== undefined) {
      throw APIError.from("BAD_REQUEST", {
        code: "oauth_redirect_required",
        message: "Link Google with the OAuth redirect flow.",
      });
    }
  }
}

function passwordPolicyApiError(error: PasswordPolicyError): APIError {
  const details = passwordPolicyErrorDetails(error);

  return APIError.from("BAD_REQUEST", {
    code: details.code,
    message: details.message,
  });
}

/** A fixed identifier is normalized once; a function is asked again at each use, for the request that is running. */
function requestIdResolver(
  requestId: string | (() => string | undefined) | undefined
): () => string {
  if (typeof requestId === "function") {
    return () => safeRequestId(requestId());
  }
  const fixed = safeRequestId(requestId);
  return () => fixed;
}

function isGoogleCallbackPath(path: string, params: unknown): boolean {
  if (path === "/callback/google" || path.endsWith("/callback/google")) {
    return true;
  }

  if (path !== "/callback/:id" && !path.endsWith("/callback/:id")) {
    return false;
  }

  const routeParams = asRecord(params);
  return routeParams?.id === "google";
}

function callbackErrorCode(
  returned: unknown
): AuthSecurityAuditEvent["errorCode"] {
  // The callback reports state and code failures only in the redirect's `error`, on an `APIError` with no body. The last
  // `error` is the one it appended: the sign-in may have put its own in the error URL.
  const location = googleCallbackRedirectLocation(returned);
  let code = "";

  if (location) {
    try {
      code =
        new URL(location, "http://localhost").searchParams
          .getAll("error")
          .at(-1)
          ?.toLowerCase() ?? "";
    } catch {
      code = "";
    }
  }

  return [
    "state_not_found",
    "state_mismatch",
    "invalid_callback_request",
    "no_code",
  ].includes(code)
    ? "invalid_callback"
    : "callback_failed";
}

function googleCallbackRedirectLocation(returned: unknown): string | undefined {
  let status: number | undefined;
  let location: string | undefined;

  if (returned instanceof Response) {
    const { headers, status: responseStatus } = returned;
    status = responseStatus;
    location = headers.get("location") ?? undefined;
  } else if (isAPIError(returned)) {
    const redirect = returned as APIError & {
      headers?: unknown;
      statusCode?: number;
    };
    status = redirect.statusCode;
    // a request the endpoint refuses as invalid carries a plain object here
    location =
      redirect.headers instanceof Headers
        ? (redirect.headers.get("location") ?? undefined)
        : undefined;
  }

  if (status === undefined || status < 300 || status >= 400) {
    return undefined;
  }

  return location;
}

function isSuccessfulGoogleCallbackRedirect(
  returned: unknown,
  state: OAuthState | undefined
): boolean {
  const location = googleCallbackRedirectLocation(returned);
  if (!location) {
    return false;
  }

  try {
    const target = new URL(location, "http://localhost");
    if (!target.searchParams.has("error")) {
      return true;
    }
    // The `callbackURL` may carry an `error` of its own. A success redirects to it exactly; a failure goes to the path
    // of `errorURL` or to the default error page. With the same path the two cannot be told apart: it stays a failure.
    return (
      location === state?.callbackURL &&
      state.errorURL !== undefined &&
      target.pathname !== new URL(state.errorURL, "http://localhost").pathname
    );
  } catch {
    return false;
  }
}

function googleLoginStartedEvent(
  input: AuthAuditHookInput
): AuthSecurityAuditEvent | undefined {
  const { body, capturedLogoutActorId, context, path, requestId } = input;
  const requestBody = asRecord(body);

  if (path !== "/sign-in/social" || requestBody?.provider !== "google") {
    return undefined;
  }

  const { session } = context;

  return {
    actorId:
      capturedLogoutActorId ??
      session?.user?.id ??
      session?.session?.userId ??
      null,
    errorCode: null,
    eventType: "google_login_started",
    outcome: "started",
    provider: "google",
    requestId,
  };
}

function googleCallbackEvent(
  input: AuthAuditHookInput
): AuthSecurityAuditEvent | undefined {
  const { capturedLogoutActorId, context, params, path, query, requestId } =
    input;

  // The callback's POST only redirects to its own GET, without reading the state: the outcome is the GET's to record.
  if (!isGoogleCallbackPath(path, params) || input.method === "POST") {
    return undefined;
  }

  const queryParams = asRecord(query);
  const { newSession, returned, session } = context;
  const user = newSession?.user;
  const actorId =
    user?.id ??
    session?.user?.id ??
    session?.session?.userId ??
    capturedLogoutActorId;

  // The endpoint reads `error` by its truthiness: an empty one is not an error from the provider.
  if (typeof queryParams?.error === "string" && queryParams.error !== "") {
    return {
      actorId: actorId ?? null,
      errorCode: "provider_error",
      eventType: "google_callback_failed",
      outcome: "failed",
      provider: "google",
      requestId,
    };
  }

  if (
    user?.id ||
    isSuccessfulGoogleCallbackRedirect(returned, input.oauthState)
  ) {
    return {
      actorId: actorId ?? null,
      errorCode: null,
      eventType: "google_callback_succeeded",
      outcome: "succeeded",
      provider: "google",
      requestId,
    };
  }

  if (returned === undefined) {
    return undefined;
  }

  const errorCode = callbackErrorCode(returned);

  return {
    actorId: actorId ?? null,
    errorCode,
    eventType: "google_callback_failed",
    outcome: "failed",
    provider: "google",
    requestId,
  };
}

function logoutEvent(
  input: AuthAuditHookInput
): AuthSecurityAuditEvent | undefined {
  const { capturedLogoutActorId, context, path, requestId } = input;

  if (path !== "/sign-out") {
    return undefined;
  }

  const { returned, session } = context;
  const sessionData = session?.session;
  const sessionUser = session?.user;
  const failed =
    isAPIError(returned) ||
    (returned instanceof Response && returned.status >= 400);

  return {
    actorId:
      capturedLogoutActorId ?? sessionUser?.id ?? sessionData?.userId ?? null,
    errorCode: failed ? "logout_failed" : null,
    eventType: failed ? "logout_failed" : "logout_succeeded",
    outcome: failed ? "failed" : "succeeded",
    provider: null,
    requestId,
  };
}

function buildAuthSecurityAuditEvent(
  input: AuthAuditHookInput
): AuthSecurityAuditEvent | undefined {
  return (
    googleLoginStartedEvent(input) ??
    googleCallbackEvent(input) ??
    logoutEvent(input)
  );
}

/** What the access log records for a request the audit hook sees finish, besides the sessions the database hooks see. */
function accessLogEventFor(
  input: AuthAuditHookInput,
  auditEvent: AuthSecurityAuditEvent | undefined
): { event: AccessLogEvent; userId: string | null } | undefined {
  const { context, path } = input;

  if (path === "/sign-out") {
    // a logout without a known session has no user to record
    return auditEvent?.eventType === "logout_succeeded" && auditEvent.actorId
      ? { event: "logout", userId: auditEvent.actorId }
      : undefined;
  }
  if (path === "/sign-in/email") {
    const { returned } = context;
    const failed =
      isAPIError(returned) ||
      (returned instanceof Response && returned.status >= 400);
    // nobody looks a user up by e-mail on a failure: the row holds the IP and the request only
    return failed ? { event: "login_failed", userId: null } : undefined;
  }
  if (auditEvent?.eventType === "google_callback_failed") {
    // only the session this request carries, if any: `capturedLogoutActorId` is set on a sign-out and belongs to no
    // callback, and the audit event's actor may have fallen back to it
    return {
      event: "login_failed",
      userId:
        context.session?.user?.id ?? context.session?.session?.userId ?? null,
    };
  }
  return undefined;
}

interface StoredSession {
  createdAt?: Date | string;
  id?: string;
  ipAddress?: string | null;
  token?: string;
  userId?: string;
}

/** The session a `/get-session` answer carries, if it carries one. */
function sessionFromGetSession(returned: unknown): StoredSession | undefined {
  const session = asRecord(asRecord(returned)?.session);
  if (!session || typeof session.userId !== "string") {
    return undefined;
  }
  return session as StoredSession;
}

function databaseLoginLockClearer(
  database: PolarisDatabase | undefined,
  secret: string
): LoginLockClearer | undefined {
  if (!database) {
    return undefined;
  }
  return async (email) => {
    await createDatabaseLoginLockStore(
      database.$client as unknown as LoginLockQueryable
    ).clear(await loginLockKey(secret, email));
  };
}

const noDatabasePasswordHashStore: PasswordHashStore = {
  crypt: () => Promise.reject(new Error("No database for the password hash.")),
  hash: () => Promise.reject(new Error("No database for the password hash.")),
};

function passwordHasherFor(
  given: PasswordHasher | undefined,
  pepper: string | undefined,
  database: PolarisDatabase | undefined
): PasswordHasher {
  return (
    given ??
    createPasswordHasher({
      pepper: usablePasswordPepper(pepper),
      store: databasePasswordHashStore(database),
    })
  );
}

function databasePasswordHashStore(
  database: PolarisDatabase | undefined
): PasswordHashStore {
  if (!database) {
    return noDatabasePasswordHashStore;
  }
  // read at each call, never held: the instance is shared by the requests of the isolate
  return createDatabasePasswordHashStore(
    () => database.$client as unknown as PasswordHashQueryable
  );
}

/**
 * The UPDATE of the date of the link, by the database clock, only while the user is at most 72 hours old. A user row
 * that is not there (the purge deleted it while the resend waited for its lock) is a failure: the e-mail must not
 * carry a link for a user that no longer exists. A user past the cap is not a failure: nothing is recorded and the
 * e-mail does not go out.
 */
export function databaseVerificationLinkRecorder(
  database: PolarisDatabase | undefined
): VerificationLinkRecorder | undefined {
  if (!database) {
    return undefined;
  }
  // read at each call, never held: the instance of the RPC context outlives the request that built it
  const client = () => database.$client as unknown as VerificationLinkQueryable;
  return async (userId) => {
    const result = await client().query(
      'UPDATE public."user" SET verification_link_expires_at = pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => $2::integer) WHERE id = $1 AND created_at > pg_catalog.clock_timestamp() - pg_catalog.make_interval(secs => $3::integer)',
      [
        userId,
        EMAIL_VERIFICATION_TTL_SECONDS,
        EMAIL_VERIFICATION_RESEND_CAP_SECONDS,
      ]
    );
    if (result.rowCount === 1) {
      return;
    }
    // Only an UPDATE that matched nothing can be the cap; any other count is a failure of the record.
    if (result.rowCount === 0) {
      const exists = await client().query(
        'SELECT 1 FROM public."user" WHERE id = $1',
        [userId]
      );
      if (exists.rowCount === 1) {
        throw new VerificationResendCapError();
      }
    }
    throw new Error("The user of the verification link was not found.");
  };
}

/**
 * The verification e-mail goes out only after its end is recorded: a link the purge of the unverified users does not
 * know about could be valid when it deletes the user. When the record fails the e-mail does not go out, and nothing
 * is thrown: the resend without a session answers the same for an address that exists and one that does not (the
 * failure is an event, the class and the SQLSTATE only, never the user or the address).
 */
function withRecordedVerificationLink(
  send: EmailVerificationSender,
  record: VerificationLinkRecorder | undefined
): EmailVerificationSender {
  if (!record) {
    return send;
  }
  return async (data, request) => {
    try {
      await record(data.user.id);
    } catch (error) {
      if (error instanceof VerificationResendCapError) {
        return;
      }
      const described = describeError(error);
      logger.error("auth_verification_link_record_failed", {
        errorClass: described.errorClass,
        sqlState: isSqlState(described.errorCode)
          ? described.errorCode
          : undefined,
      });
      return;
    }
    await send(data, request);
  };
}

function emailVerificationOptions(
  emailDelivery: AuthEmailDelivery | undefined,
  record: VerificationLinkRecorder | undefined
): BetterAuthOptions["emailVerification"] {
  if (!emailDelivery) {
    return undefined;
  }
  return {
    autoSignInAfterVerification: false,
    expiresIn: EMAIL_VERIFICATION_TTL_SECONDS,
    sendOnSignIn: false,
    sendOnSignUp: true,
    sendVerificationEmail: withRecordedVerificationLink(
      emailDelivery.sendVerificationEmail,
      record
    ),
  };
}

/**
 * The state of the running request; an instance of a single request keeps one, made once with the instance. An
 * instance that serves many requests (its identifier is a function) must read it from the request scope: kept by the
 * instance, the actor of one logout would reach the audit of another request.
 */
function requestStateResolver(
  requestState: (() => AuthRequestState) | undefined,
  requestId: CreateBetterAuthOptions["requestId"]
): () => AuthRequestState {
  if (requestState) {
    return requestState;
  }
  if (typeof requestId === "function") {
    throw new Error(
      "A Better Auth instance shared between requests needs the request state of the request scope."
    );
  }
  const state = newAuthRequestState();
  return () => state;
}

export function createBetterAuth({
  accessLogWriter,
  auditEventWriter,
  authorizationEpochBumper,
  baseURL,
  database,
  databaseAdapter,
  emailDelivery,
  googleProvider,
  legalAcceptanceRecorder,
  loginLockClearer,
  passwordHasher,
  passwordPepper,
  plugins,
  requestId,
  requestState,
  runInBackground,
  secret,
  verificationLinkRecorder,
}: CreateBetterAuthOptions) {
  const currentRequestId = requestIdResolver(requestId);
  const currentState = requestStateResolver(requestState, requestId);
  const writeAuditEvent =
    auditEventWriter ??
    (database ? databaseAuditEventWriter(database) : undefined);
  const clearLoginLock =
    loginLockClearer ?? databaseLoginLockClearer(database, secret);
  const hasher = passwordHasherFor(passwordHasher, passwordPepper, database);

  // Without a database or a writer (the test adapter) nothing is recorded.
  const accessLogEnabled = Boolean(accessLogWriter ?? database);
  const writeAccessLog: AccessLogWriter = guardAccessLogWriter(
    accessLogWriter ??
      (database
        ? // the pool is read at each write, never held: this instance may outlive the request that built it
          createDatabaseAccessLogWriter({
            query: (config) => database.$client.query(config),
          })
        : () => Promise.resolve(false))
  );
  // The last IP recorded for a session in the request that is running: it only keeps one request from recording the
  // same change twice, and the session row keeps it between requests. It belongs to the request, so another request
  // starts with none (the database drops a repeat of the same IP within minutes, ADR 0092; a lost entry costs a
  // query, a kept one would cost a record of access).
  const recordedSessionIp = (sessionId: string): string | undefined =>
    currentState().recordedSessionIps.get(sessionId);
  const rememberRecordedSessionIp = (sessionId: string, ip: string) => {
    currentState().recordedSessionIps.set(sessionId, ip);
  };

  // A password reset revokes every offline lease of the user (plan section 56):
  // the database function bumps the epoch of the memberships and revokes the
  // live grants. Without a database (the test adapter) there is nothing to bump.
  const bumpAuthorizationEpoch =
    authorizationEpochBumper ??
    (database
      ? async (userId: string) => {
          await bumpUserAuthorizationEpoch(database, userId);
        }
      : undefined);

  // The acceptance given at sign-up is recorded once the user exists. Without a database or a recorder (the
  // test adapter) nothing is recorded.
  const recordSignUpAcceptance: SignUpLegalAcceptanceRecorder | undefined =
    legalAcceptanceRecorder ??
    (database
      ? (entry) =>
          recordLegalAcceptance(
            database.$client as unknown as LegalAcceptanceQueryable,
            { ...entry, origin: "signup", requestId: currentRequestId() }
          )
      : undefined);

  if (!writeAuditEvent) {
    throw new Error(
      "An audit event writer is required for the test database adapter."
    );
  }

  const resolvedDatabase =
    databaseAdapter ??
    (database
      ? drizzleAdapter(database, {
          provider: "pg",
          schema: authSchema,
        })
      : undefined);

  if (!resolvedDatabase) {
    throw new Error("A Better Auth database adapter is required.");
  }

  const captureLogoutSession = createAuthMiddleware(async (context) => {
    validateAuthRedirectTargets(context);
    validateSignUpLegalAcceptance(context);
    await validateVerifiedAccountLinkingRequest(context);
    await normalizeAndValidatePasswordRequest(context);

    if (context.path !== "/sign-out") {
      return;
    }

    const currentSession = (await getSessionFromCtx(
      context
    )) as unknown as AuthHookContext["session"];
    const { session, user } = currentSession ?? {};
    currentState().logoutActorId = user?.id ?? session?.userId ?? null;
  });
  const auditHook = createAuthMiddleware(async (context) => {
    const authContext = context.context as unknown as AuthHookContext;
    if (await revokeSessionPastAbsoluteLimit(context, authContext.returned)) {
      // the answer of a session that no longer exists: nothing to audit, nothing to record
      return context.json(null);
    }
    // Taken before the hook reads the session: a renewal that is due on that read fills `newSession` too, and that
    // one is not a session the callback opened.
    const { newSession } = authContext;
    await attachGoogleCallbackSession(context, authContext);
    const { logoutActorId: capturedLogoutActorId } = currentState();
    const event = buildAuthSecurityAuditEvent({
      body: context.body,
      capturedLogoutActorId,
      context: { ...authContext, newSession },
      method: context.method,
      oauthState: await getOAuthState(),
      params: context.params,
      path: context.path,
      query: context.query,
      requestId: currentRequestId(),
    });

    if (accessLogEnabled) {
      const accessEvent = accessLogEventFor(
        {
          body: context.body,
          capturedLogoutActorId,
          context: authContext,
          params: context.params,
          path: context.path,
          query: context.query,
          requestId: currentRequestId(),
        },
        event
      );
      // before the audit event: a failure of that write must not leave the access unrecorded
      if (accessEvent) {
        await writeAccessLog({
          ...accessEvent,
          ip: requestIp(context.headers ?? context.request?.headers),
          requestId: currentRequestId(),
        });
      }
      if (context.path === "/get-session") {
        await recordSessionIpChange(context, authContext.returned);
      }
    }

    if (event) {
      await writeAuditEvent(event);
    }
  });

  // A successful Google callback that opened no session of its own: the session it carries, if any, is the actor of
  // the audit event.
  async function attachGoogleCallbackSession(
    context: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
    authContext: AuthHookContext
  ): Promise<void> {
    if (
      !(
        isGoogleCallbackPath(context.path, context.params) &&
        !authContext.newSession?.user?.id &&
        googleCallbackRedirectLocation(authContext.returned) !== undefined &&
        !authContext.session?.user?.id
      )
    ) {
      return;
    }
    try {
      const callbackSession = (await getSessionFromCtx(context)) as unknown as
        | AuthHookContext["session"]
        | null;
      if (callbackSession) {
        authContext.session = callbackSession;
      }
    } catch {
      // A successful OAuth callback can be a link flow with an existing session.
    }
  }

  // The absolute limit of 30 days (ADR 0017) is applied to the one read `/get-session` already made, so the request
  // never reads the session twice. A session past it is revoked here and its cookie cleared; the answer becomes
  // `null`, as for a session that does not exist. A failed revoke leaves as an error: the session is never answered.
  // Says whether it did: a request that is not a `/get-session`, or whose session is inside the limit, is left alone.
  async function revokeSessionPastAbsoluteLimit(
    context: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
    returned: unknown
  ): Promise<boolean> {
    if (context.path !== "/get-session") {
      return false;
    }
    const session = sessionFromGetSession(returned);
    if (
      !(
        session?.token &&
        (session.createdAt === undefined ||
          isSessionPastAbsoluteExpiration(session.createdAt))
      )
    ) {
      return false;
    }
    await context.context.internalAdapter.deleteSession(session.token);
    deleteSessionCookie(
      context as unknown as Parameters<typeof deleteSessionCookie>[0]
    );
    return true;
  }

  // A request from another IP than the one the session row holds is an access of its own: it is recorded when
  // it happens, not only at the daily refresh, and the row then holds the new IP (so the next request of the
  // same IP costs nothing). Without a record, the row is left as it was and the next request tries again: that holds
  // for the daily refresh as well, which leaves the row with the old IP when its own record failed.
  async function recordSessionIpChange(
    context: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
    returned: unknown
  ): Promise<void> {
    const session = sessionFromGetSession(returned);
    const headers = context.headers ?? context.request?.headers;
    const ip = requestIp(headers);
    const rowIp = requestIpForSessionRow(headers);
    if (
      !(session?.id && session.token && session.userId && ip && rowIp) ||
      session.ipAddress === rowIp
    ) {
      return;
    }
    // the refresh of this very request may have recorded the IP already: then only the row is left to update
    const recorded =
      recordedSessionIp(session.id) === ip ||
      (await writeAccessLog({
        event: "session_refreshed",
        ip,
        requestId: currentRequestId(),
        userId: session.userId,
      }));
    if (!recorded) {
      return;
    }
    rememberRecordedSessionIp(session.id, ip);
    try {
      await (
        context.context as unknown as {
          internalAdapter: {
            updateSession: (
              token: string,
              data: { ipAddress: string }
            ) => Promise<unknown>;
          };
        }
      ).internalAdapter.updateSession(session.token, { ipAddress: rowIp });
    } catch (error) {
      logServerError({
        error,
        method: "GET",
        requestId: currentRequestId(),
        route: "/api/auth/get-session",
      });
    }
  }

  const securityOptions = betterAuthSecurityOptions(baseURL, runInBackground);

  return betterAuth({
    account: {
      accountLinking: {
        allowDifferentEmails: false,
        disableImplicitLinking: true,
        enabled: true,
        requireLocalEmailVerified: true,
        trustedProviders: [],
        updateUserInfoOnLink: false,
      },
      encryptOAuthTokens: true,
    },
    ...securityOptions,
    advanced: {
      ...securityOptions.advanced,
      database: { joins: true },
    },
    appName: "Polaris",
    baseURL,
    database: resolvedDatabase,
    databaseHooks: {
      session: {
        create: {
          after: async (session, hookContext) => {
            await writeAccessLog({
              event: "login_succeeded",
              ip: requestIp(
                hookContext?.headers ?? hookContext?.request?.headers
              ),
              requestId: currentRequestId(),
              userId: session.userId,
            });
          },
        },
        update: {
          // the session is extended once a day of use (`updateAge`): that is the daily record of access, with the
          // IP of this request. The row takes the IP only when `/get-session` has seen the record made
          before: (data, hookContext) => {
            if (accessLogEnabled && data.expiresAt && hookContext) {
              currentState().refreshing.add(hookContext);
            }
            return Promise.resolve();
          },
          after: async (session, hookContext) => {
            if (
              !(
                session &&
                hookContext &&
                currentState().refreshing.delete(hookContext)
              )
            ) {
              return;
            }
            // `/get-session` revokes this session right after the refresh (absolute limit): no access to record
            if (isSessionPastAbsoluteExpiration(session.createdAt)) {
              return;
            }
            const ip = requestIp(
              hookContext.headers ?? hookContext.request?.headers
            );
            // the hooks of the update run after the ones of `/get-session`, which may have recorded this IP already
            if (ip && recordedSessionIp(session.id) === ip) {
              return;
            }
            const recorded = await writeAccessLog({
              event: "session_refreshed",
              ip,
              requestId: currentRequestId(),
              userId: session.userId,
            });
            if (recorded && ip) {
              rememberRecordedSessionIp(session.id, ip);
            }
          },
        },
      },
      account: {
        create: {
          before: async (data) => ({ data: { ...data, idToken: null } }),
        },
        update: {
          before: async (data) => ({ data: { ...data, idToken: null } }),
        },
      },
      user: {
        create: {
          // Only the sign-up by email carries an acceptance (checked by the before hook). A failed record
          // leaves the user without it: the acceptance control then asks for it at the first access,
          // because what lets the person in is the row, never this request.
          after: async (user, hookContext) => {
            if (
              hookContext?.path !== "/sign-up/email" ||
              !recordSignUpAcceptance
            ) {
              return;
            }
            try {
              for (const document of LEGAL_DOCUMENT_IDS) {
                // biome-ignore lint/performance/noAwaitInLoops: two rows, one after the other
                await recordSignUpAcceptance({ document, userId: user.id });
              }
            } catch (error) {
              // the person is left with no proof of acceptance and nobody would know: a named event the
              // operational alert counts (ADR 0100). Class and SQLSTATE only, never the user or the e-mail.
              const described = describeError(error);
              logger.error("legal_acceptance_signup_record_failed", {
                errorClass: described.errorClass,
                requestId: currentRequestId(),
                sqlState: isSqlState(described.errorCode)
                  ? described.errorCode
                  : undefined,
              });
            }
          },
        },
      },
    },
    emailAndPassword: emailDelivery
      ? {
          autoSignIn: false,
          enabled: true,
          maxPasswordLength: 256,
          minPasswordLength: 1,
          ...(emailDelivery.sendExistingAccount
            ? { onExistingUserSignUp: emailDelivery.sendExistingAccount }
            : {}),
          onPasswordReset: async ({ user }) => {
            // Better Auth revokes the sessions only after this hook returns, so a
            // failure here must never escape: the password is already changed and
            // the reset token consumed. Sessions are what authorize a sync, so
            // revoking them still makes every offline lease useless; the failed
            // step is logged for the operator to see. Each step runs even when
            // the one before failed: the reset also lifts the sign-in lock of the
            // e-mail (ADR 0100) and is audited.
            const steps: (() => Promise<void> | undefined)[] = [
              () => bumpAuthorizationEpoch?.(user.id),
              () => clearLoginLock?.(user.email),
              () =>
                writeAuditEvent(
                  passwordAuditEvent(
                    "password_reset_completed",
                    user.id,
                    currentRequestId()
                  )
                ),
            ];
            for (const step of steps) {
              try {
                // biome-ignore lint/performance/noAwaitInLoops: one after the other, each failure on its own
                await step();
              } catch (error) {
                logServerError({
                  error,
                  method: "POST",
                  requestId: currentRequestId(),
                  route: "/api/auth/reset-password",
                });
              }
            }
          },
          password: {
            hash: (password) => hasher.hash(password),
            verify: (input) => hasher.verify(input),
          },
          requireEmailVerification: true,
          resetPasswordTokenExpiresIn: PASSWORD_RESET_TTL_SECONDS,
          revokeSessionsOnPasswordReset: true,
          sendResetPassword: emailDelivery.sendPasswordReset,
        }
      : { enabled: false },
    emailVerification: emailVerificationOptions(
      emailDelivery,
      verificationLinkRecorder ?? databaseVerificationLinkRecorder(database)
    ),
    hooks: { after: auditHook, before: captureLogoutSession },
    logger: {
      level: "error",
      log: (level) =>
        logger.error("better_auth_internal_error", { logLevel: level }),
    },
    session: {
      cookieCache: { enabled: false },
      expiresIn: SESSION_IDLE_TTL_SECONDS,
      freshAge: SESSION_REFRESH_INTERVAL_SECONDS,
      updateAge: SESSION_REFRESH_INTERVAL_SECONDS,
    },
    ...(googleProvider ? { socialProviders: { google: googleProvider } } : {}),
    ...(plugins ? { plugins } : {}),
    secret,
  });
}
