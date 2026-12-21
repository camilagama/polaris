import { browserConnection } from "../../lib/browser-connection";
import type { OfflineRuntime } from "../../offline/runtime/offline-runtime";
import { waitingChanges } from "../../offline/runtime/sync-status";
import { tillIsFailing } from "./import-model";

export function tillFailing(runtime: OfflineRuntime | null): boolean {
  const snapshot = runtime?.getSnapshot() ?? null;
  return tillIsFailing({
    quietRetries: runtime?.retriesQuietly() ?? false,
    reason: snapshot?.reason ?? null,
    serverFailing: browserConnection.isServerFailing(),
    waiting: snapshot ? waitingChanges(snapshot) : 0,
  });
}
