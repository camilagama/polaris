import { describe, expect, it } from "vitest";
import type { LogoutWorkspace } from "../offline/logout-guard";
import { readClosedQueueOnDisk } from "./use-device-queue";

const STORE = "0199c2d0-0000-7000-8000-00000000a001";

function workspace(
  counts: { pending: number; rejected: number; sending: number },
  label = STORE
): LogoutWorkspace {
  return {
    label,
    outbox: {
      snapshot: () =>
        Promise.resolve({ ...counts, blockedBy: null, commands: [] }),
    } as unknown as LogoutWorkspace["outbox"],
    purge: () => Promise.reject(new Error("never purged here")),
    release: () => undefined,
    trySync: () => Promise.reject(new Error("never sent here")),
  };
}

describe("a fila da loja lida do disco", () => {
  it("conta o que está sendo enviado, somando os workspaces da loja", async () => {
    const queue = await readClosedQueueOnDisk(
      [
        workspace({ pending: 0, rejected: 0, sending: 2 }),
        workspace({ pending: 1, rejected: 3, sending: 4 }),
        workspace({ pending: 9, rejected: 9, sending: 9 }, "outra loja"),
      ],
      STORE,
      () => Promise.resolve(false)
    );
    expect(queue).toMatchObject({
      counts: { pending: 1, rejected: 3, sending: 6 },
      kind: "counted",
    });
  });
});
