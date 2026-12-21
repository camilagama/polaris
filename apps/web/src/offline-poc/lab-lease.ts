import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import {
  type OfflineLeaseKey,
  signOfflineLease,
} from "../lib/offline-lease-token";

const LAB_KEY: OfflineLeaseKey = {
  id: "lab",
  secret: "lab-secret-lab-secret-lab-secret-0123456789",
};
export const HOUR = 3_600_000;
export const LAB_DEVICE_ID = "0199c2d0-0000-7000-8000-0000000000d1";

export const labUuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

export async function signLabLease(input: {
  capabilities: readonly string[];
  deviceId: string;
  expiresAt: Date;
  issuedAt: Date;
  organizationId: string;
  userId: string;
}) {
  return await signOfflineLease(
    buildOfflineLeaseClaims({ ...input, epoch: 0, grantId: labUuid(9000) }),
    LAB_KEY
  );
}
