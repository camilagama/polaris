import { MediaUploadCommandConflictError } from "@polaris/domain/catalog/media";
import {
  ProductDeletedError,
  ProductVariantNotFoundError,
} from "@polaris/domain/catalog/product";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertProductCanReceiveMedia,
  countActiveImages,
  createProductMediaAsset,
  listProductMedia,
  removeProductMedia,
  reorderProductMedia,
} from "./media-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const mocks = vi.hoisted(() => ({
  assertRoomFor: vi.fn(),
  recordTenantAuditEvent: vi.fn(),
}));

vi.mock("./entitlement-enforcement", () => ({
  assertRoomFor: mocks.assertRoomFor,
}));
vi.mock("./tenant-audit", () => ({
  recordTenantAuditEvent: mocks.recordTenantAuditEvent,
}));

const identity: TenantRequestIdentity = {
  capability: "product:update",
  organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  role: "owner",
  userId: "user-1",
};
const { organizationId } = identity;
const productId = "0199c2d0-0000-7000-8000-000000000001";
const assetId = "0199c2d0-0000-7000-8000-0000000000a1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b1";
const createdAt = new Date("2026-10-08T12:00:00.000Z");

const uploadInput = {
  byteSize: 4,
  height: 200,
  inputFingerprint: "fingerprint",
  productId,
  storageKey: "media/key",
  uploadCommandId: "de305d54-75b4-431b-adb2-eb6b9e546014",
  variantIds: [] as string[],
  width: 600,
};

const asset = {
  assetId,
  byteSize: 4,
  contentType: "image/webp",
  createdAt,
  height: 200,
  position: 0,
  width: 600,
};
const stored = {
  ...asset,
  inputFingerprint: "fingerprint",
  productId,
  uploadCommandId: uploadInput.uploadCommandId,
};
const live = [{ deletedAt: null }];
const deleted = [{ deletedAt: createdAt }];

/** Answers each `select()` with the next scripted rows, in call order. */
function scripted(selects: unknown[][], deletedLinks: unknown[] = []) {
  const conditions: { params: unknown[]; sql: string }[] = [];
  const writes: string[] = [];
  const query = (rows: unknown[]) => {
    const builder: Record<string, unknown> = {};
    for (const method of [
      "for",
      "from",
      "groupBy",
      "innerJoin",
      "limit",
      "onConflictDoNothing",
      "orderBy",
      "returning",
    ]) {
      builder[method] = () => builder;
    }
    builder.where = (condition: SQL) => {
      conditions.push(new PgDialect().sqlToQuery(condition));
      return builder;
    };
    // biome-ignore lint/suspicious/noThenProperty: awaitable stand-in for a Drizzle query builder.
    builder.then = (
      resolve: (value: unknown[]) => unknown,
      reject: (reason: unknown) => unknown
    ) => Promise.resolve(rows).then(resolve, reject);
    return builder;
  };
  const transaction = {
    delete: () => {
      writes.push("delete");
      return query(deletedLinks);
    },
    insert: () => ({
      values: () => {
        writes.push("insert");
        return query([{ createdAt, id: assetId }]);
      },
    }),
    select: () => query(selects.shift() ?? []),
    update: () => {
      writes.push("update");
      return { set: () => query([]) };
    },
  } as unknown as TenantRequestTransaction;
  return { conditions, transaction, writes };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("a repeated upload command", () => {
  it("answers the image it already made, marked as a replay", async () => {
    const { transaction, writes } = scripted([[stored], [{ variantId }]]);

    const result = await createProductMediaAsset(
      transaction,
      identity,
      uploadInput
    );

    expect(result).toEqual({
      asset: {
        ...asset,
        createdAt: createdAt.toISOString(),
        variantIds: [variantId],
      },
      replayed: true,
    });
    expect(writes).toEqual([]);
  });

  it.each([
    ["another picture", { inputFingerprint: "other" }],
    ["another product", { productId: "0199c2d0-0000-7000-8000-000000000002" }],
  ])("is refused when it now carries %s", async (_label, change) => {
    const { transaction } = scripted([[stored], []]);

    await expect(
      createProductMediaAsset(transaction, identity, {
        ...uploadInput,
        ...change,
      })
    ).rejects.toBeInstanceOf(MediaUploadCommandConflictError);
  });
});

describe("a new upload", () => {
  /** No earlier command, the product under lock, still none, no images yet. */
  const upTo = (product: unknown[], ...rest: unknown[][]) =>
    scripted([[], product, [], ...rest]);

  it("links the image and records it in the audit", async () => {
    const { transaction, writes } = upTo(live, [{ total: 0 }], []);

    await expect(
      createProductMediaAsset(transaction, identity, uploadInput)
    ).resolves.toMatchObject({ asset: { assetId }, replayed: false });

    expect(writes).toEqual(["insert", "insert"]);
    expect(mocks.recordTenantAuditEvent).toHaveBeenCalledExactlyOnceWith(
      transaction,
      identity,
      expect.objectContaining({
        entityId: productId,
        eventType: "product.media_uploaded",
      })
    );
  });

  it.each(["images.per_product.max", "images.active.max"])(
    "inserts nothing when the plan limit %s is reached",
    async (limit) => {
      mocks.assertRoomFor.mockImplementation((_transaction, _scope, key) =>
        key === limit ? Promise.reject(new Error(key)) : Promise.resolve()
      );
      const { transaction, writes } = upTo(live, [{ total: 0 }], []);

      await expect(
        createProductMediaAsset(transaction, identity, uploadInput)
      ).rejects.toThrow(limit);
      expect(writes).toEqual([]);
    }
  );

  it("is refused for a deleted product", async () => {
    const { transaction, writes } = upTo(deleted, [{ total: 0 }], []);

    await expect(
      createProductMediaAsset(transaction, identity, uploadInput)
    ).rejects.toBeInstanceOf(ProductDeletedError);
    expect(writes).toEqual([]);
  });

  it.each([
    ["a variant twice", [variantId, variantId], [{ id: variantId }]],
    ["a variant of another product", [variantId], []],
  ])("is refused when it names %s", async (_label, variantIds, found) => {
    const { transaction, writes } = upTo(live, found, [{ total: 0 }], []);

    await expect(
      createProductMediaAsset(transaction, identity, {
        ...uploadInput,
        variantIds,
      })
    ).rejects.toBeInstanceOf(ProductVariantNotFoundError);
    expect(writes).toEqual([]);
  });
});

describe("the check before an upload is processed", () => {
  const check = (selects: unknown[][], variantIds: string[] = []) =>
    assertProductCanReceiveMedia(
      scripted(selects).transaction,
      organizationId,
      productId,
      variantIds
    );

  it("refuses a deleted product", async () => {
    await expect(check([deleted, [{ total: 0 }]])).rejects.toBeInstanceOf(
      ProductDeletedError
    );
  });

  it.each([
    ["a variant twice", [variantId, variantId], [{ id: variantId }]],
    ["a variant of another product", [variantId], []],
  ])("refuses %s", async (_label, variantIds, found) => {
    await expect(
      check([live, [{ total: 0 }], found], variantIds)
    ).rejects.toBeInstanceOf(ProductVariantNotFoundError);
  });
});

describe("the images of a product", () => {
  it("are listed with the variants each one is linked to", async () => {
    const { transaction } = scripted([[asset], [{ assetId, variantId }]]);

    await expect(
      listProductMedia(transaction, organizationId, productId)
    ).resolves.toMatchObject([{ assetId, variantIds: [variantId] }]);
  });

  it("stop counting for the plan once their product is deleted", async () => {
    const { conditions, transaction } = scripted([[{ total: 3 }]]);

    await expect(countActiveImages(transaction, organizationId)).resolves.toBe(
      3
    );
    expect(conditions[0]?.sql).toBe(
      '("product_media"."organization_id" = $1 and "products"."deleted_at" is null)'
    );
    expect(conditions[0]?.params).toEqual([organizationId]);
  });

  it("that are already gone are not reported or audited as removed", async () => {
    const { transaction } = scripted([live], []);

    await expect(
      removeProductMedia(transaction, identity, { assetId, productId })
    ).resolves.toEqual({ removed: false });
    expect(mocks.recordTenantAuditEvent).not.toHaveBeenCalled();
  });

  it("are not rewritten or audited when the order asked is the current one", async () => {
    const { transaction, writes } = scripted([
      live,
      [{ assetId, position: 0 }],
      [asset],
      [],
    ]);

    await reorderProductMedia(transaction, identity, {
      assetIds: [assetId],
      productId,
    });

    expect(writes).toEqual([]);
    expect(mocks.recordTenantAuditEvent).not.toHaveBeenCalled();
  });

  it("cannot be reordered once the product is deleted", async () => {
    const { transaction, writes } = scripted([
      deleted,
      [{ assetId, position: 0 }],
    ]);

    await expect(
      reorderProductMedia(transaction, identity, {
        assetIds: [assetId],
        productId,
      })
    ).rejects.toBeInstanceOf(ProductDeletedError);
    expect(writes).toEqual([]);
  });
});
