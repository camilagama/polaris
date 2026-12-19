import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { FeePreview } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { FeePreviewDetails } = await import("./sale-summary-panel");

const UNKNOWN_PARAGRAPH =
  /<p class="([^"]*)">(Forma de receber: não informada\. Taxas e prazo desconhecidos\.)<\/p>/;

const WITHOUT_PROFILE: FeePreview = {
  anticipation: { text: "não se aplica", tone: "not_applicable" },
  feeCents: null,
  processing: { text: "desconhecida", tone: "unknown" },
  profileText: "Sem perfil de pagamento",
  settlementText: "prazo desconhecido",
  withoutProfile: true,
};

describe("a frase da prévia sem forma de receber, no Resumo", () => {
  const html = renderToStaticMarkup(
    <FeePreviewDetails preview={WITHOUT_PROFILE} />
  );
  const paragraph = html.match(UNKNOWN_PARAGRAPH);

  it("usa text-pretty contra palavra sozinha na última linha", () => {
    expect(paragraph).not.toBeNull();
    expect(paragraph?.[1]?.split(" ")).toContain("text-pretty");
  });

  it("mantém o texto exatamente igual", () => {
    expect(paragraph?.[2]).toBe(
      "Forma de receber: não informada. Taxas e prazo desconhecidos."
    );
  });
});
