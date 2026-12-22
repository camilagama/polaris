import {
  InventoryQuantityLimitError,
  StockCommandConflictError,
} from "@polaris/domain/inventory/inventory";
import { describe, expect, it, vi } from "vitest";
import { InvalidSyncPayloadError } from "../push";
import {
  createStockCountHandler,
  createStockReceiveHandler,
  createStockWriteOffHandler,
} from "./stock-commands";

const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const commandId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity = {
  capability: "sync:push",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};
const adjusting = { ...identity, capability: "inventory:adjust" };

const receive = {
  occurredOn: "2026-09-03",
  quantity: 5,
  unitCost: "8.5",
  variantId,
};
const writeOff = {
  occurredOn: "2026-09-03",
  quantity: 3,
  reasonCode: "other",
  reasonNote: "Enchente",
  variantId,
};
const count = {
  occurredOn: "2026-09-03",
  physicalQuantity: 11,
  valuationUnitCost: "3.25",
  variantId,
};

function balanceOf(quantity: number, version: number) {
  return vi.fn(() => Promise.resolve({ balance: { quantity, version } }));
}

describe("offline stock commands: what reaches the ledger and the answer", () => {
  it("receives on the date written in the command", async () => {
    const receiveStock = balanceOf(25, 7);
    const handler = createStockReceiveHandler({
      receiveStock: receiveStock as never,
    });
    await handler.execute({} as never, identity, handler.parse(receive), {
      baseVersion: null,
      commandId,
    });
    expect(receiveStock).toHaveBeenCalledWith(
      {},
      adjusting,
      expect.objectContaining({ occurredOn: "2026-09-03" })
    );
  });

  it("writes off the quantity and the reason the device sent, and answers the new balance", async () => {
    const writeOffStock = balanceOf(17, 12);
    const handler = createStockWriteOffHandler({
      writeOffStock: writeOffStock as never,
    });
    const result = await handler.execute(
      {} as never,
      identity,
      handler.parse(writeOff),
      { baseVersion: null, commandId }
    );
    expect(writeOffStock).toHaveBeenCalledWith({}, adjusting, {
      ...writeOff,
      commandId,
      commandVersion: 1,
      requestId: commandId,
    });
    expect(result).toEqual({ quantity: 17, variantId, version: 12 });
  });

  it("counts the quantity and the cost the device sent, and answers the new balance", async () => {
    const inventoryCount = balanceOf(11, 8);
    const handler = createStockCountHandler({
      inventoryCount: inventoryCount as never,
    });
    const result = await handler.execute(
      {} as never,
      identity,
      handler.parse(count),
      { baseVersion: 5, commandId }
    );
    expect(inventoryCount).toHaveBeenCalledWith({}, adjusting, {
      ...count,
      commandId,
      commandVersion: 1,
      expectedVersion: 5,
      requestId: commandId,
    });
    expect(result).toEqual({ quantity: 11, variantId, version: 8 });
  });
});

describe("offline stock commands: refusals that must not be retried", () => {
  it("refuses a write-off date that is not text, even one that reads like a date", () => {
    const handler = createStockWriteOffHandler();
    expect(() =>
      handler.parse({ ...writeOff, occurredOn: ["2026-09-03"] })
    ).toThrow(InvalidSyncPayloadError);
  });

  it("refuses a cost or a quantity past the ledger's limits as an invalid payload", () => {
    const handler = createStockReceiveHandler();
    expect(() =>
      handler.parse({ ...receive, unitCost: "9".repeat(30) })
    ).toThrow(InvalidSyncPayloadError);
    expect(() =>
      handler.parse({ ...receive, quantity: 2_147_483_648 })
    ).toThrow(InvalidSyncPayloadError);
  });

  it("names a balance past the limit, and refuses as invalid a command ID already used for something else", () => {
    const { classify } = createStockReceiveHandler();
    expect(classify(new InventoryQuantityLimitError())).toBe(
      "inventory_quantity_limit"
    );
    expect(classify(new StockCommandConflictError())).toBe("invalid_payload");
  });
});
