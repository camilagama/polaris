import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runOrganizationPurges } from "./organization-purge-job";

const org = "org_1";
const started = new Date("2026-10-17T12:00:00.000Z");

function fixture(
  input: {
    markTouched?: (call: number) => Promise<void>;
    now?: () => Date;
    objects?: string[];
    withMedia?: boolean;
    assets?: number;
  } = {}
) {
  const objects = new Set(input.objects ?? []);
  const bucket = {
    delete: vi.fn((keys: string | string[]) => {
      for (const key of [keys].flat()) {
        objects.delete(key);
      }
      return Promise.resolve();
    }),
    list: vi.fn((options: { prefix: string }) =>
      Promise.resolve({
        objects: [...objects]
          .filter((key) => key.startsWith(options.prefix))
          .map((key) => ({ key, uploaded: started })),
        truncated: false,
      })
    ),
  };
  const claims = [{ attempt: 1, organizationId: org, phase: "purge" as const }];
  const client = {
    claimOrganizationPurge: vi.fn((_lease: number) =>
      Promise.resolve(claims.shift() ?? null)
    ),
    completeOrganizationPurgeSweep: vi.fn((_id: string) =>
      Promise.resolve(true)
    ),
    listOrganizationPurgeMedia: vi.fn((_id: string) =>
      Promise.resolve(
        input.withMedia === false
          ? []
          : Array.from({ length: input.assets ?? 1 }, (_, index) => {
              const id = `0199c2d0-0000-7000-8000-${index.toString(16).padStart(12, "0")}`;
              return { id, storageKey: `media/v2/${org}/${id}.jpg` };
            })
      )
    ),
    markOrganizationPurgeStorageTouched: vi.fn((_id: string) =>
      input.markTouched
        ? input.markTouched(
            client.markOrganizationPurgeStorageTouched.mock.calls.length
          )
        : Promise.resolve()
    ),
    purgeOrganizationData: vi.fn((_id: string) => Promise.resolve()),
    recordOrganizationPurgeFailure: vi.fn((_id: string, _code: string) =>
      Promise.resolve()
    ),
  };
  const run = () =>
    runOrganizationPurges({
      bucket: bucket as never,
      client: client as never,
      now: input.now ?? (() => started),
    });
  return { bucket, client, run };
}

function quiet() {
  return {
    error: vi.spyOn(logger, "error").mockImplementation(() => undefined),
    warn: vi.spyOn(logger, "warn").mockImplementation(() => undefined),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the checks before each removal of an organization's images", () => {
  it("asks the database again before the first batch, so a hold placed then removes nothing", async () => {
    quiet();
    const f = fixture({
      markTouched: (call) =>
        call >= 3
          ? Promise.reject(new Error("legal_hold_active"))
          : Promise.resolve(),
    });

    const report = await f.run();

    expect(report.failed).toBe(1);
    expect(f.bucket.delete).not.toHaveBeenCalled();
    expect(f.client.purgeOrganizationData).not.toHaveBeenCalled();
    expect(f.client.recordOrganizationPurgeFailure).toHaveBeenCalledWith(
      org,
      "legal_hold_active"
    );
  });

  it("asks the database once for the mark, once more before the media, once before the batch and once before the prefix", async () => {
    quiet();
    const f = fixture();

    await f.run();

    expect(f.client.markOrganizationPurgeStorageTouched).toHaveBeenCalledTimes(
      4
    );
  });

  it("asks the database before each batch of 1000 keys when there are several", async () => {
    quiet();
    const f = fixture({ assets: 400 });

    await f.run();

    const keys = f.bucket.delete.mock.calls.map((call) => [call[0]].flat());
    expect(keys.map((batch) => batch.length)).toEqual([1000, 200]);
    expect(f.client.markOrganizationPurgeStorageTouched).toHaveBeenCalledTimes(
      5
    );
  });
});

describe("the late objects the second sweep finds", () => {
  it("logs nothing when there is nothing late to remove", async () => {
    const spies = quiet();
    const f = fixture({ withMedia: false });

    const report = await f.run();

    expect(report.swept).toBe(1);
    expect(spies.warn).not.toHaveBeenCalled();
  });

  it("logs the count when an export wrote late", async () => {
    const spies = quiet();
    const f = fixture({ withMedia: false });
    f.client.purgeOrganizationData.mockImplementationOnce(() => {
      f.bucket.list.mockImplementationOnce(() =>
        Promise.resolve({
          objects: [
            { key: `exports/v1/${org}/late/data.json`, uploaded: started },
          ],
          truncated: false,
        })
      );
      return Promise.resolve();
    });

    await f.run();

    expect(spies.warn).toHaveBeenCalledWith(
      "organization_purge_sweep_removed",
      expect.objectContaining({ objects: 1, outcome: "partial" })
    );
  });
});

describe("the budget of the run", () => {
  it("always takes the first purge, even when the clock already jumped past the budget", async () => {
    quiet();
    const clock = vi
      .fn<() => Date>()
      .mockReturnValueOnce(started)
      .mockReturnValue(new Date(started.getTime() + 10 * 60_000));
    const f = fixture({ now: clock });

    const report = await f.run();

    expect(f.client.claimOrganizationPurge).toHaveBeenCalled();
    expect(report.purged).toBe(1);
  });
});
