import type { ClaimedDataExport } from "@polaris/db/privacy-maintenance";
import { FAILED_EXPORT_KEEP_HOURS } from "@polaris/domain/privacy/data-export";
import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runDataExports } from "./data-export-job";

const organizationId = "org_1";
const exportId = "0199c2d0-0000-7000-8000-0000000000aa";
const lease = "0199c2d0-0000-7000-8000-0000000000bb";
const now = new Date("2026-10-17T12:00:00.000Z");

const active: ClaimedDataExport = {
  attempt: 1,
  formats: ["json"],
  id: exportId,
  leaseToken: null,
  mode: "active",
  organizationId,
  requestedBy: "user_1",
};

type Options =
  | {
      readImagePage?: (
        after: string | null,
        rows: number
      ) => Promise<unknown[]>;
    }
  | undefined;

function fixture(
  input: {
    claims?: (ClaimedDataExport | null)[];
    closedImages?: { assetId: string; byteSize: number; storageKey: string }[];
    collect?: ReturnType<typeof vi.fn>;
    failDataExport?: () => Promise<boolean>;
  } = {}
) {
  const claims = [...(input.claims ?? [active, null])];
  const client = {
    claimDataExport: vi.fn(() => Promise.resolve(claims.shift() ?? null)),
    claimDataExportById: vi.fn(
      (_exportId: string, _organizationId: string, _lease: number) =>
        Promise.resolve(claims.shift() ?? null)
    ),
    completeDataExport: vi.fn(() =>
      Promise.resolve({ expiresAt: now, totalBytes: 1 })
    ),
    expireDataExports: vi.fn((_hours: number, _limit: number) =>
      Promise.resolve(0)
    ),
    failDataExport: vi.fn((_id: string, _code: string, _final: boolean) =>
      input.failDataExport ? input.failDataExport() : Promise.resolve(true)
    ),
    listClosedExportMedia: vi.fn(
      (
        _exportId: string,
        _lease: string,
        _after: string | null,
        _limit: number
      ) => Promise.resolve(input.closedImages ?? [])
    ),
    listDataExportsToDelete: vi.fn((_limit: number) => Promise.resolve([])),
    markDataExportFilesDeleted: vi.fn(() => Promise.resolve(true)),
    recordDataExportFile: vi.fn(
      (_file: {
        exportId: string;
        key: string;
        name: string;
        ordinal: number;
        sizeBytes: number;
      }) => Promise.resolve()
    ),
  };
  const bucket = {
    delete: vi.fn((_keys: string | string[]) => Promise.resolve()),
    get: vi.fn((_key: string) => Promise.resolve(null)),
    list: vi.fn((_options: { prefix: string }) =>
      Promise.resolve({ objects: [], truncated: false })
    ),
    put: vi.fn((_key: string, _value: Uint8Array, _options: unknown) =>
      Promise.resolve({ etag: "e" })
    ),
  };
  const collect =
    input.collect ??
    vi.fn(
      (
        _transaction: unknown,
        _organizationId: string,
        _formats: string[],
        _options?: Options
      ) =>
        Promise.resolve({
          entries: [{ bytes: new Uint8Array([1, 2, 3]), name: "data/a.json" }],
          images: [],
          summaries: [{ columns: ["id"], name: "organizacao", rows: 1 }],
        })
    );
  const passThrough = vi.fn(
    (_claimed: ClaimedDataExport, operation: (tx: never) => Promise<unknown>) =>
      operation({} as never)
  );
  const run = () =>
    runDataExports({
      bucket,
      client,
      collect,
      now: () => now,
      readAsRequester: passThrough,
      readClosedExport: passThrough,
    } as never);
  return { bucket, client, collect, run };
}

function quiet() {
  return {
    warn: vi.spyOn(logger, "warn").mockImplementation(() => undefined),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the sweep of the hourly run of the exports", () => {
  it("expires failed exports 100 at a time and lists 50 to delete", async () => {
    const f = fixture({ claims: [null] });

    await f.run();

    expect(f.client.expireDataExports).toHaveBeenCalledWith(
      FAILED_EXPORT_KEEP_HOURS,
      100
    );
    expect(f.client.listDataExportsToDelete).toHaveBeenCalledWith(50);
  });
});

describe("the files an export stores", () => {
  it("stores each archive as a private zip and records the size of the bytes it stored", async () => {
    const f = fixture();

    const report = await f.run();

    expect(report.ready).toBe(1);
    expect(f.bucket.put).toHaveBeenCalledTimes(1);
    const [key, bytes, options] = f.bucket.put.mock.calls[0] ?? [];
    expect(options).toEqual({
      httpMetadata: {
        cacheControl: "private, no-store",
        contentType: "application/zip",
      },
    });
    expect(f.client.recordDataExportFile).toHaveBeenCalledWith({
      exportId,
      key,
      name: `polaris-dados-${now.toISOString().slice(0, 10)}.zip`,
      ordinal: 1,
      sizeBytes: bytes?.length,
    });
  });
});

describe("what the reader of a closed export is given", () => {
  it("hands the images of a closed export over with the size each one has", async () => {
    const images = [
      { assetId: "a1", byteSize: 7, storageKey: "media/v2/org_1/a1.webp" },
    ];
    const collect = vi.fn(
      async (
        _transaction: unknown,
        _organizationId: string,
        _formats: string[],
        options?: Options
      ) => ({
        entries: [{ bytes: new Uint8Array([1]), name: "data/a.json" }],
        images: (await options?.readImagePage?.(null, 500)) ?? [],
        summaries: [{ columns: ["id"], name: "organizacao", rows: 1 }],
      })
    );
    const f = fixture({
      claims: [{ ...active, leaseToken: lease, mode: "closed" }, null],
      closedImages: images.map((image) => ({ ...image, extra: "ignored" })),
      collect,
    });

    await f.run();

    expect((await collect.mock.results[0]?.value)?.images).toEqual(images);
  });

  it("gives the requester's read no closed-export options, even when the claim carries a lease", async () => {
    const f = fixture({ claims: [{ ...active, leaseToken: lease }, null] });

    await f.run();

    expect(f.collect).toHaveBeenCalledTimes(1);
    expect(f.collect.mock.calls[0]?.[3]).toBeUndefined();
  });

  it("gives a closed claim without a lease no options either", async () => {
    const f = fixture({
      claims: [{ ...active, leaseToken: null, mode: "closed" }, null],
    });

    await f.run();

    expect(f.collect).toHaveBeenCalledTimes(1);
    expect(f.collect.mock.calls[0]?.[3]).toBeUndefined();
  });
});

describe("a failure that could not be recorded", () => {
  it("is not counted as a failed export, and only logged", async () => {
    const spy = quiet();
    const f = fixture({
      collect: vi.fn(() => Promise.reject(new Error("boom"))),
      failDataExport: () => Promise.reject(new Error("database down")),
    });

    const report = await f.run();

    expect(report.failed).toBe(0);
    expect(report.ready).toBe(0);
    expect(spy.warn).toHaveBeenCalledWith("data_export_failure_not_recorded", {
      exportId,
    });
  });
});
