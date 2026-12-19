import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SaleEvaluation } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SummaryPanel } = await import("./sale-summary-panel");
const { idleSubmission } = await import("./sale-form-model");

const noop = () => undefined;
const EMPTY_NOTE =
  /<p class="([^"]*)" id="sale-empty-note">Escolha um item para poder confirmar a venda\.<\/p>/;

const evaluation = {
  dateText: "",
  feePreview: null,
  methodChosen: false,
  occurredAtOverride: null,
  profileChosen: false,
  split: null,
} as unknown as SaleEvaluation;

describe("a frase do botão desligado do Resumo vazio", () => {
  const html = renderToStaticMarkup(
    <SummaryPanel
      empty
      errors={{}}
      evaluation={evaluation}
      offline={false}
      onDiscardCancel={noop}
      onDiscardConfirm={noop}
      onDiscardRequest={noop}
      onKeepOnDevice={undefined}
      onRefresh={noop}
      showRequired={false}
      submission={idleSubmission}
      summary={null}
    />
  );

  it("usa text-pretty contra palavra sozinha na última linha", () => {
    const paragraph = html.match(EMPTY_NOTE);
    expect(paragraph).not.toBeNull();
    expect(paragraph?.[1]?.split(" ")).toContain("text-pretty");
  });
});
