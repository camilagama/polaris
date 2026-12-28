import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import { AppVersionLineView } from "./app-version-line";

const CURRENT = {
  // 20:00 UTC of the 28th is already the 29th in Tokyo
  activatedAt: Date.parse("2026-10-28T20:00:00.000Z"),
  id: "a1b2c3d4e5f6",
  // 01:30 UTC of the 28th is 22:30 of the 27th in São Paulo and 10:30 of the 28th in Tokyo
  publishedAt: Date.parse("2026-10-28T01:30:00.000Z"),
  seenAt: null,
  urgent: false,
  workerId: null,
};

describe("a linha da versão num aparelho fora do fuso de São Paulo", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Asia/Tokyo");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("diz a publicação na hora de São Paulo e a entrada no dia do aparelho", () => {
    const html = renderToStaticMarkup(
      <AppVersionLineView
        snapshot={{
          current: CURRENT,
          pending: null,
          swapping: false,
          work: NO_PENDING_WORK,
        }}
      />
    );
    expect(html).toContain(">Versão de 27/10, 22:30 · atualizado em 29/10</p>");
  });
});
