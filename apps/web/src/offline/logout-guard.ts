import { type AttentionSummary, buildAttention } from "./attention";
import type { Outbox } from "./outbox/outbox";

/**
 * Leaving this device safely (plan PR59). Queued commands are the only copy of
 * work the server has not seen, so logging out must never lose them quietly.
 * For each workspace (a user's organization on this device):
 *
 * 1. nothing queued: the local data is purged and the session can end;
 * 2. something queued: try to send it first. If that empties the queue, purge and
 *    end the session;
 * 3. otherwise (no network, a refusal, still waiting) the logout is BLOCKED and
 *    the person chooses: try again, look at what needs attention, or discard it
 *    explicitly. Discarding is never the default and never implied.
 *
 * After the session ends, the local data of the workspace is purged: the outbox
 * (with the signed leases in it) and the local collections. The purge itself
 * refuses to drop queued commands unless told to (`discardPending`), so even a
 * bug here cannot lose them silently.
 *
 * The order for a caller is: `attemptLogout` (or `discardAndLogout`) first, and
 * end the server session only when it says `ready`: a failed purge then leaves
 * the person signed in, with their data, instead of signed out with leftovers.
 */
export interface LogoutWorkspace {
  label: string;
  /** The store the queue belongs to, apart from the text of `label`. */
  organizationId?: string | undefined;
  outbox: Outbox;
  /** Removes this workspace's local data; refuses queued commands unless told to discard. */
  purge: (options: { discardPending: boolean }) => Promise<void>;
  /** Frees what was opened only to inspect this workspace; safe to call twice. */
  release?: () => Promise<void> | void;
  /**
   * Removes everything except the queue (the local collections, the lease), for a
   * workspace nothing is reading when the logout is blocked by queued work.
   * Safe to call twice; the queue is never touched.
   */
  scrub?: () => Promise<void>;
  /**
   * Sends what is queued (the caller wires `syncOutbox`); rejects when there is no network, and with
   * `SendNotStartedError` when there is one but the send cannot even begin.
   */
  trySync: () => Promise<unknown>;
}

/** With a connection at hand, nothing was sent: the store of this queue is not open to send it. */
export class SendNotStartedError extends Error {
  constructor() {
    super("logout_send_not_started");
    this.name = "SendNotStartedError";
  }
}

export type LogoutBlockReason =
  /** The sync could not reach the server, or was never started (`unsent`). */
  | "offline"
  /** The server refused something: it needs a person (see the attention panel). */
  | "refused"
  /** Sent, but commands are still waiting (the server did not take them all). */
  | "still_pending";

/**
 * Why the panel cannot say the queue was tried. `not_started` can be sent from the screen it is on, but its store did
 * not finish opening; no other one can. `other_store` belongs to a store that is not on screen, `closed` to a closed
 * store (`closed_see` where its panel can be offered) and `plan` to a plan without offline use (`plan_manager` for
 * whoever sees the Assinatura).
 */
export type LogoutUnsent =
  | "closed"
  | "closed_see"
  | "not_started"
  | "other_store"
  | "plan"
  | "plan_manager";

export interface BlockedWorkspace {
  attention: AttentionSummary;
  label: string;
  organizationId?: string | undefined;
  pending: number;
  reason: LogoutBlockReason;
  /** Commands whose answer is unknown: the server may already have applied them. */
  sending: number;
  total: number;
  /** Absent when the queue can be sent from here and `reason` says what happened. */
  unsent?: LogoutUnsent | undefined;
}

export type LogoutOutcome =
  | { status: "ready" }
  | { blocked: BlockedWorkspace[]; status: "blocked" };

async function snapshotOf(workspace: LogoutWorkspace) {
  return await workspace.outbox.snapshot();
}

async function settle(
  workspace: LogoutWorkspace
): Promise<BlockedWorkspace | null> {
  if ((await snapshotOf(workspace)).commands.length === 0) {
    return null;
  }
  let reachedServer = true;
  let unsent: LogoutUnsent | undefined;
  try {
    await workspace.trySync();
  } catch (error) {
    // No network (or the server is down), or no send at all: the queue is untouched and safe.
    reachedServer = false;
    if (error instanceof SendNotStartedError) {
      unsent = "not_started";
    }
  }
  const after = await snapshotOf(workspace);
  if (after.commands.length === 0) {
    return null;
  }
  let reason: LogoutBlockReason = "still_pending";
  if (!reachedServer) {
    reason = "offline";
  } else if (after.rejected > 0) {
    reason = "refused";
  }
  return {
    attention: buildAttention(after),
    label: workspace.label,
    organizationId: workspace.organizationId,
    pending: after.pending,
    reason,
    sending: after.sending,
    total: after.commands.length,
    unsent,
  };
}

async function releaseAll(workspaces: readonly LogoutWorkspace[]) {
  await Promise.all(workspaces.map((workspace) => workspace.release?.()));
}

export interface LogoutHold {
  /**
   * Asked once nothing is left to send and before anything is purged, the last moment the person can still stay
   * with the device as it was.
   */
  hold?: (() => boolean) | undefined;
}

/** Nothing is left to send and nothing was purged: the caller asked to stop there. */
export interface HeldLogout {
  status: "held";
}

/** Tries to log out without losing anything: sends first, purges only what is empty. */
export function attemptLogout(
  workspaces: readonly LogoutWorkspace[]
): Promise<LogoutOutcome>;
export function attemptLogout(
  workspaces: readonly LogoutWorkspace[],
  options: LogoutHold
): Promise<HeldLogout | LogoutOutcome>;
export async function attemptLogout(
  workspaces: readonly LogoutWorkspace[],
  options: LogoutHold = {}
): Promise<HeldLogout | LogoutOutcome> {
  try {
    return await attemptLogoutUnreleased(workspaces, options);
  } finally {
    await releaseAll(workspaces);
  }
}

async function attemptLogoutUnreleased(
  workspaces: readonly LogoutWorkspace[],
  { hold }: LogoutHold
): Promise<HeldLogout | LogoutOutcome> {
  const blocked: BlockedWorkspace[] = [];
  const clear: LogoutWorkspace[] = [];
  for (const workspace of workspaces) {
    // biome-ignore lint/performance/noAwaitInLoops: one workspace at a time keeps the network use gentle
    const result = await settle(workspace);
    if (result) {
      blocked.push(result);
    } else {
      clear.push(workspace);
    }
  }
  if (blocked.length > 0) {
    // Nothing is purged while any workspace still holds work: the person decides first.
    // A workspace nothing is reading gives up its copy of the data, never its queue,
    // blocked or not (an organization with an empty queue is not purged here, but its data goes).
    await Promise.allSettled(
      workspaces.map((workspace) => workspace.scrub?.())
    );
    return { blocked, status: "blocked" };
  }
  if (hold?.()) {
    return { status: "held" };
  }
  for (const workspace of clear) {
    // biome-ignore lint/performance/noAwaitInLoops: purged one by one so a failure names where it stopped
    await workspace.purge({ discardPending: false });
  }
  return { status: "ready" };
}

export class LogoutDiscardNotConfirmedError extends Error {
  constructor() {
    super("logout_discard_not_confirmed");
    this.name = "LogoutDiscardNotConfirmedError";
  }
}

/**
 * The explicit "log out and discard what is queued" action. It needs the
 * person's confirmation as an argument so no caller can reach it by accident,
 * and reports how many commands were thrown away.
 */
export async function discardAndLogout(
  workspaces: readonly LogoutWorkspace[],
  options: { confirmed: boolean }
): Promise<{ discarded: number; status: "ready" }> {
  if (!options.confirmed) {
    await releaseAll(workspaces);
    throw new LogoutDiscardNotConfirmedError();
  }
  try {
    return await discardUnreleased(workspaces);
  } finally {
    await releaseAll(workspaces);
  }
}

async function discardUnreleased(
  workspaces: readonly LogoutWorkspace[]
): Promise<{ discarded: number; status: "ready" }> {
  let discarded = 0;
  for (const workspace of workspaces) {
    // biome-ignore lint/performance/noAwaitInLoops: purged one by one so a failure names where it stopped
    discarded += (await snapshotOf(workspace)).commands.length;
    await workspace.purge({ discardPending: true });
  }
  return { discarded, status: "ready" };
}
