import type { PushCommandReadModel } from "@polaris/contracts";
import type { runSyncCommand } from "@polaris/db/sync-command-repository";
import { describe, expect, it } from "vitest";
import { InvalidOfflineLeaseKeyError } from "../../lib/offline-lease-token";
import { type PushDependencies, pushCommands } from "./push";
import {
  afterExpiry,
  command,
  handler,
  hashKeys,
  keys,
  lease,
  withTenant,
} from "./push-test-doubles";

/** Answers each command as the database frame does for a new one, and keeps what it was asked. */
function frame() {
  const asked: Parameters<typeof runSyncCommand>[2][] = [];
  const run: typeof runSyncCommand = async (
    _transaction,
    _identity,
    input,
    execute
  ) => {
    asked.push(input);
    if (input.precheckFailure) {
      return {
        code: input.precheckFailure,
        replayed: false,
        result: null,
        status: "rejected",
      };
    }
    const result = await execute({} as never);
    return { code: null, replayed: false, result, status: "accepted" };
  };
  return { asked, run };
}

async function push(
  sent: PushCommandReadModel,
  overrides: Partial<PushDependencies> = {}
) {
  const { execute, value } = handler();
  const { asked, run } = frame();
  const results = await pushCommands([sent], {
    handlers: [value],
    hashKeys,
    keys,
    now: () => afterExpiry,
    runSyncCommand: run,
    withTenant,
    ...overrides,
  });
  return { asked, execute, result: results[0] };
}

describe("the codes the device reads from a refused command", () => {
  it("answers lease_invalid for a lease that does not verify", async () => {
    const { result } = await push(await command(1, { lease: "garbage" }));

    expect(result?.code).toBe("lease_invalid");
  });

  it("answers capability_not_in_lease for a lease without the capability", async () => {
    const { result } = await push(
      await command(1, { lease: await lease(["sale:create"]) })
    );

    expect(result?.code).toBe("capability_not_in_lease");
  });

  // lease_invalid is what the rejection alert watches: another refusal of the same command must not hide it.
  it.each([
    ["an unknown type", { type: "unknown.type" }],
    ["an oversized payload", { payload: { name: "x".repeat(300 * 1024) } }],
  ])("keeps lease_invalid over %s", async (_label, overrides) => {
    const { result } = await push(
      await command(1, { ...overrides, lease: "garbage" })
    );

    expect(result?.code).toBe("lease_invalid");
  });

  it("refuses as invalid_payload a payload that cannot be written as JSON, without failing the batch", async () => {
    const { execute, result } = await push(
      await command(1, { payload: { count: 1n, name: "Ana" } })
    );

    expect(result?.code).toBe("invalid_payload");
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("a failure that is not the command's fault", () => {
  it("fails the push when the lease key of the server is unusable, so the device keeps the command", async () => {
    const sent = await command(1);

    await expect(
      push(sent, {
        keys: {
          ...keys,
          verification: [{ id: keys.signing.id, secret: "short" }],
        },
      })
    ).rejects.toBeInstanceOf(InvalidOfflineLeaseKeyError);
  });

  it("fails the push when the parser breaks, instead of refusing the payload", async () => {
    const broken = handler({
      parse: () => {
        throw new TypeError("parser broke");
      },
    });

    await expect(
      push(await command(1), { handlers: [broken.value] })
    ).rejects.toThrow("parser broke");
  });
});

describe("what the server takes from the command itself", () => {
  it("hands the frame the time the device queued it, which it checks against the lease window", async () => {
    const sent = await command(1);

    const { asked } = await push(sent);

    expect(asked[0]?.createdAt).toEqual(new Date(sent.createdAt));
  });

  it("hands the handler the version the person edited", async () => {
    const { execute } = await push(await command(1, { baseVersion: 3 }));

    expect(execute).toHaveBeenCalledWith(
      {},
      {},
      { name: "Cliente 1" },
      expect.objectContaining({ baseVersion: 3 })
    );
  });
});
