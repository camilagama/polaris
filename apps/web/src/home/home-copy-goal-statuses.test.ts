import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import type { PreferenceStorage } from "../lib/current-organization-model";
import { HOME_COPY_KEY_PREFIX } from "../lib/period-summary-cache";
import { readHomeCopy, writeHomeCopy } from "./home-copy";
import type { GoalView } from "./home-model";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const READ_AT = "2026-10-15T14:00:00.000Z";

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: PreferenceStorage = {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
  return { storage, values };
}

function goalWith(status: GoalReadModel["status"]): GoalReadModel {
  const settled = status === "completed" || status === "missed";
  return {
    achievedValue: settled ? "1000.00" : null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-14",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: null,
    settledAt: settled ? "2026-10-15T03:00:00.000Z" : null,
    startsOn: "2026-10-01",
    status,
    target: "1000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
  };
}

describe("cada status aceito de uma meta passa pela cópia do Início", () => {
  it.each(["active", "cancelled", "completed", "missed"] as const)(
    "o status %s volta inteiro da cópia",
    (status) => {
      const { storage, values } = memoryStorage();
      const view: GoalView =
        status === "active"
          ? { goal: goalWith(status), kind: "active", others: 0 }
          : { goal: goalWith(status), kind: "settled" };

      writeHomeCopy(storage, ORG, {
        before: null,
        goal: { at: READ_AT, view },
      });

      expect(values.has(`${HOME_COPY_KEY_PREFIX}${ORG}`)).toBe(true);
      expect(readHomeCopy(storage, ORG)?.goal).toEqual({ at: READ_AT, view });
    }
  );
});
