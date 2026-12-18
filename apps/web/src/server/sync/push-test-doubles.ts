import type { PushCommandReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { InvalidSyncPayloadError, type SyncCommandHandler } from "./push";

const key = { id: "k1", secret: "s".repeat(40) };
export const keys = { signing: key, verification: [key] };
export const hashKeys = { current: "h".repeat(32), previous: [] };
export const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const expiresAt = new Date(issuedAt.getTime() + 72 * 3_600_000);
export const afterExpiry = new Date(expiresAt.getTime() + 3_600_000);

export const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

export async function lease(capabilities = ["customer:update"]) {
  return await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities,
      deviceId,
      epoch: 0,
      expiresAt,
      grantId: uuid(900),
      issuedAt,
      organizationId: "org-1",
      userId: "user-1",
    }),
    key
  );
}

export async function command(
  n: number,
  overrides: Partial<PushCommandReadModel> = {}
): Promise<PushCommandReadModel> {
  return {
    baseVersion: null,
    commandId: uuid(n),
    createdAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
    deviceId,
    lease: await lease(),
    payload: { name: `Cliente ${n}` },
    type: "customer.create",
    ...overrides,
  };
}

export function handler(overrides: Partial<SyncCommandHandler> = {}) {
  const execute = vi.fn(() => Promise.resolve({ ok: true }));
  const value: SyncCommandHandler = {
    capability: "customer:update",
    classify: () => null,
    execute,
    parse: (payload) => {
      if (
        typeof payload !== "object" ||
        payload === null ||
        Array.isArray(payload) ||
        typeof (payload as { name?: unknown }).name !== "string"
      ) {
        throw new InvalidSyncPayloadError();
      }
      return payload;
    },
    type: "customer.create",
    ...overrides,
  };
  return { execute, value };
}

export function withTenant<T>(
  operation: (transaction: never, identity: never) => Promise<T>
) {
  return operation({} as never, {} as never);
}
