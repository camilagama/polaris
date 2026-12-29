import { useEffect, useRef } from "react";
import type { Outbox } from "../outbox/outbox";
import type { LocalWorkspace } from "./use-local-workspace";

/**
 * The server's reads do not follow the device, so what leaves the queue (sent, or discarded elsewhere) is told, as it
 * was last seen there. Only the same queue is compared: its first reading, another store and a lost copy say nothing
 * of a send. The screens are told once at the end of a run of the send, so all it took leaves in one call.
 */
export function useReadAgainAfterSend<Kept extends { commandId: string }>(
  workspace: LocalWorkspace | null,
  read: (outbox: Outbox) => Promise<Kept[]>,
  readAgain: (left: Kept[]) => void
): void {
  const held = useRef<{ kept: Kept[]; outbox: Outbox } | null>(null);
  useEffect(() => {
    const outbox = workspace?.stores?.outbox;
    if (!outbox) {
      return;
    }
    let current = true;
    read(outbox)
      .then((kept) => {
        if (!current) {
          return;
        }
        const before = held.current;
        held.current = { kept, outbox };
        if (before?.outbox !== outbox) {
          return;
        }
        const left = before.kept.filter(
          (was) => !kept.some((is) => is.commandId === was.commandId)
        );
        if (left.length > 0) {
          readAgain(left);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [read, readAgain, workspace]);
}
