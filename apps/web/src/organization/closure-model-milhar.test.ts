import { describe, expect, it } from "vitest";
import { type QueueCounts, queueNotice } from "./closure-model";

const counted = (counts: Partial<QueueCounts>) =>
  queueNotice({
    counts: { pending: 0, rejected: 0, sending: 0, ...counts },
    kind: "counted",
  });

describe("the closure notice writes the counts with the thousands point", () => {
  it("sums pending and sending changes", () => {
    expect(counted({ pending: 1000, sending: 200 })).toEqual({
      blocks: true,
      lines: [
        "Este aparelho guarda 1.200 alterações que o Polaris ainda não recebeu. Envie antes de encerrar.",
      ],
    });
  });

  it("writes the rejected records", () => {
    expect(counted({ rejected: 1500 })).toEqual({
      blocks: true,
      lines: [
        "Este aparelho tem 1.500 registros recusados. Resolva em Precisa de ação antes de encerrar.",
      ],
    });
  });

  it("keeps the singular without a point", () => {
    expect(counted({ pending: 1, rejected: 1 }).lines).toEqual([
      "Este aparelho guarda 1 alteração que o Polaris ainda não recebeu. Envie antes de encerrar.",
      "Este aparelho tem 1 registro recusado. Resolva em Precisa de ação antes de encerrar.",
    ]);
  });
});
