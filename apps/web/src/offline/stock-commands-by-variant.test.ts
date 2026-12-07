import { describe, expect, it } from "vitest";
import type { OutboxCommand } from "./outbox/command";
import { queuedCommandsByVariant } from "./stock-commands";

const V1 = "0199c2d0-0000-7000-8000-0000000000b1";
const V2 = "0199c2d0-0000-7000-8000-0000000000b2";

function command(seq: number, type: string, payload: unknown): OutboxCommand {
  return {
    attempts: 0,
    baseVersion: null,
    commandId: `0199c2d0-0000-7000-8000-${seq.toString(16).padStart(12, "0")}`,
    createdAt: "2026-11-02T10:00:00.000Z",
    deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
    lastAttemptAt: null,
    lease: "lease",
    organizationId: "org-1",
    payload: payload as OutboxCommand["payload"],
    rejection: null,
    seq,
    status: "pending",
    type,
  } as unknown as OutboxCommand;
}

describe("the queue grouped by the variant each command touches", () => {
  it("keeps the commands of one variant in queue order, a stock command and a sale together", () => {
    const receive = command(1, "stock.receive", { variantId: V1 });
    const sale = command(2, "sale.confirm", {
      items: [{ quantity: 1, variantId: V1 }],
    });
    const count = command(3, "stock.count", { variantId: V1 });
    const byVariant = queuedCommandsByVariant([receive, sale, count]);
    expect(byVariant.get(V1)).toEqual([receive, sale, count]);
  });

  it("holds nothing for a command that touches no variant", () => {
    const byVariant = queuedCommandsByVariant([
      command(1, "product.create", { variantId: V1 }),
      command(2, "customer.create", {}),
    ]);
    expect([...byVariant.keys()]).toEqual([]);
  });

  it("does not break on a stock command or a sale with no payload", () => {
    const byVariant = queuedCommandsByVariant([
      command(1, "stock.receive", null),
      command(2, "sale.confirm", null),
      command(3, "stock.write_off", { variantId: 7 }),
    ]);
    expect([...byVariant.keys()]).toEqual([]);
  });

  it("skips a sale line that has no variant or no numeric quantity", () => {
    const sale = command(1, "sale.confirm", {
      items: [
        { quantity: 1 },
        { quantity: "2", variantId: V2 },
        null,
        { quantity: 1, variantId: V1 },
        { quantity: 2, variantId: V1 },
      ],
    });
    const byVariant = queuedCommandsByVariant([sale]);
    expect([...byVariant.keys()]).toEqual([V1]);
    expect(byVariant.get(V1)).toEqual([sale]);
  });
});
