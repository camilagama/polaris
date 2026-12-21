import { describe, expect, it } from "vitest";
import { normalizeAccessLogRequest } from "./access-log";

const DAY_MS = 24 * 60 * 60 * 1000;
const REFERENCE = "1234567-42.2026.8.26.0100";
const FROM = "2026-10-01T00:00:00.000Z";

function windowOf(days: number) {
  return normalizeAccessLogRequest({
    from: FROM,
    ip: "203.0.113.7",
    legalReference: REFERENCE,
    to: new Date(new Date(FROM).getTime() + days * DAY_MS).toISOString(),
  });
}

describe("a janela da leitura do registro de acesso", () => {
  it("aceita 31 dias exatos, escritos em dias e não pela constante", () => {
    const request = windowOf(31);
    expect(request.to.getTime() - request.from.getTime()).toBe(31 * DAY_MS);
  });

  it("recusa 31 dias e 1 ms", () => {
    expect(() =>
      normalizeAccessLogRequest({
        from: FROM,
        ip: "203.0.113.7",
        legalReference: REFERENCE,
        to: new Date(new Date(FROM).getTime() + 31 * DAY_MS + 1).toISOString(),
      })
    ).toThrow("invalid_window");
  });
});
