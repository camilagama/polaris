import { polarisContract } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { MAX_PERIOD_DAYS, rangeProblem } from "../dashboard/result-period";
import {
  REASON_MAX,
  reasonOf,
} from "../subscription/subscription-commands-model";

const periodInput = polarisContract.report.periodSummary["~orpc"].inputSchema;
const cancelRenewalInput =
  polarisContract.billing.cancelRenewal["~orpc"].inputSchema;

interface Verdict {
  issues?: readonly unknown[] | undefined;
}

interface InputSchema {
  "~standard": { validate: (value: unknown) => Promise<Verdict> | Verdict };
}

const DAY_MS = 86_400_000;
const FIRST_DAY = "2024-01-01";

function dayAfter(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function rangeOf(days: number): { from: string; to: string } {
  return { from: FIRST_DAY, to: dayAfter(FIRST_DAY, days - 1) };
}

async function accepts(
  schema: InputSchema | undefined,
  value: unknown
): Promise<boolean> {
  const result = await schema?.["~standard"].validate(value);
  return !result?.issues;
}

function periodAccepted({ from, to }: { from: string; to: string }) {
  return accepts(periodInput, {
    from,
    organizationId: "loja-1",
    to,
  });
}

function reasonAccepted(reason: string) {
  return accepts(cancelRenewalInput, {
    organizationId: "loja-1",
    reason,
    requestId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  });
}

describe("período do Resultado na tela e no contrato", () => {
  it("a rota tem o schema de entrada", () => {
    expect(periodInput).toBeDefined();
  });

  it("o limite da tela é o último dia que o contrato aceita", async () => {
    const atLimit = rangeOf(MAX_PERIOD_DAYS);
    const pastLimit = rangeOf(MAX_PERIOD_DAYS + 1);

    expect(rangeProblem(atLimit.from, atLimit.to)).toBeNull();
    expect(await periodAccepted(atLimit)).toBe(true);
    expect(rangeProblem(pastLimit.from, pastLimit.to)).toBe("too_long");
    expect(await periodAccepted(pastLimit)).toBe(false);
  });
});

describe("motivo do cancelamento na tela e no contrato", () => {
  it("a rota tem o schema de entrada", () => {
    expect(cancelRenewalInput).toBeDefined();
  });

  it("o contrato aceita REASON_MAX caracteres e recusa um a mais", async () => {
    expect(await reasonAccepted("a".repeat(REASON_MAX))).toBe(true);
    expect(await reasonAccepted("a".repeat(REASON_MAX + 1))).toBe(false);
  });

  it("a tela corta no limite que o contrato aceita", async () => {
    const cut = reasonOf("a".repeat(REASON_MAX + 20));

    expect(cut).toHaveLength(REASON_MAX);
    expect(await reasonAccepted(cut ?? "")).toBe(true);
  });
});
