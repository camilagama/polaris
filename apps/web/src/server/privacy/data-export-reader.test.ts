import type { ClaimedDataExport } from "@polaris/db/privacy-maintenance";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createDatabase: vi.fn(),
  poolEnd: vi.fn(),
  withAuthorizedTenantTransaction: vi.fn(),
  withClosedExportTransaction: vi.fn(),
}));

vi.mock("@polaris/db/client", () => ({
  createDatabase: mocks.createDatabase,
}));
vi.mock("@polaris/db/tenant-transaction", () => ({
  withAuthorizedTenantTransaction: mocks.withAuthorizedTenantTransaction,
}));
vi.mock("@polaris/db/closed-export-reader", () => ({
  withClosedExportTransaction: mocks.withClosedExportTransaction,
}));

const { createClosedExportReader, createRequesterReader } = await import(
  "./data-export-reader"
);

const claimed: ClaimedDataExport = {
  attempt: 1,
  formats: ["json"],
  id: "0199c2d0-0000-7000-8000-0000000000aa",
  leaseToken: "0199c2d0-0000-7000-8000-0000000000bb",
  mode: "active",
  organizationId: "org_1",
  requestedBy: "user_1",
};

const db = { name: "db" };
const transaction = { name: "transaction" } as never;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.poolEnd.mockResolvedValue(undefined);
  mocks.createDatabase.mockReturnValue({
    db,
    pool: { end: mocks.poolEnd },
  });
  mocks.withAuthorizedTenantTransaction.mockImplementation(
    (_db: unknown, _context: unknown, work: (tx: never) => unknown) =>
      work(transaction)
  );
  mocks.withClosedExportTransaction.mockImplementation(
    (_db: unknown, _claimed: unknown, work: (tx: never) => unknown) =>
      work(transaction)
  );
});

describe("the reader of an export as the person who asked", () => {
  it("opens one connection, reads as that person with the export capability in a repeatable-read snapshot, and closes it", async () => {
    const operation = vi.fn(() => Promise.resolve("copy"));

    const result = await createRequesterReader("postgres://privacy")(
      claimed,
      operation
    );

    expect(result).toBe("copy");
    expect(mocks.createDatabase).toHaveBeenCalledWith("postgres://privacy", {
      maxConnections: 1,
    });
    expect(mocks.withAuthorizedTenantTransaction).toHaveBeenCalledWith(
      db,
      {
        authenticatedUserId: "user_1",
        capability: "organization:export",
        isolationLevel: "repeatable read",
        requestedOrganizationId: "org_1",
        requireLegalAcceptance: false,
      },
      expect.any(Function)
    );
    expect(operation).toHaveBeenCalledWith(transaction);
    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it("closes the connection when the read fails, and keeps the failure of the read", async () => {
    const failure = new Error("read failed");

    await expect(
      createRequesterReader("postgres://privacy")(claimed, () =>
        Promise.reject(failure)
      )
    ).rejects.toBe(failure);

    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it("does not let a failure to close the connection hide what was read", async () => {
    mocks.poolEnd.mockRejectedValue(new Error("pool already closed"));

    await expect(
      createRequesterReader("postgres://privacy")(claimed, () =>
        Promise.resolve("copy")
      )
    ).resolves.toBe("copy");
  });
});

describe("the reader of the export of a closed organization", () => {
  const closed: ClaimedDataExport = { ...claimed, mode: "closed" };

  it("opens one connection, reads under the claim of the export and closes it", async () => {
    const operation = vi.fn(() => Promise.resolve("copy"));

    const result = await createClosedExportReader("postgres://privacy")(
      closed,
      operation
    );

    expect(result).toBe("copy");
    expect(mocks.createDatabase).toHaveBeenCalledWith("postgres://privacy", {
      maxConnections: 1,
    });
    expect(mocks.withClosedExportTransaction).toHaveBeenCalledWith(
      db,
      closed,
      expect.any(Function)
    );
    expect(mocks.withAuthorizedTenantTransaction).not.toHaveBeenCalled();
    expect(operation).toHaveBeenCalledWith(transaction);
    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it("closes the connection when the read fails, and keeps the failure of the read", async () => {
    const failure = new Error("read failed");

    await expect(
      createClosedExportReader("postgres://privacy")(closed, () =>
        Promise.reject(failure)
      )
    ).rejects.toBe(failure);

    expect(mocks.poolEnd).toHaveBeenCalledTimes(1);
  });

  it("does not let a failure to close the connection hide what was read", async () => {
    mocks.poolEnd.mockRejectedValue(new Error("pool already closed"));

    await expect(
      createClosedExportReader("postgres://privacy")(closed, () =>
        Promise.resolve("copy")
      )
    ).resolves.toBe("copy");
  });
});
