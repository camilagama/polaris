import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DeltaChip, type KpiDelta, KpiTile } from "./kpi-card";

/**
 * The dot is drawn by CSS from a mark of the chip. Where it lands on the screen is measured in the browser
 * (e2e/home/kpi-zero-pill-dot); here, which chips carry the mark that both places of the dot select.
 */
const SELECTS_THE_SENTENCE_FOR_THE_NOTE =
  /has-\[\[data-kpi-flat-sentence\]\]:after:content-/;
const SELECTS_THE_SENTENCE_FOR_THE_DETAIL =
  /group-has-\[\[data-kpi-flat-sentence\]\]\/support:before:content-/;

const FLAT: KpiDelta = {
  money: false,
  spoken: "ficou igual",
  text: "0,0%",
  trend: "flat",
};

const chip = (delta: KpiDelta) =>
  renderToStaticMarkup(<DeltaChip delta={delta} />);

describe("the dot after a flat change", () => {
  it("marks the sentence and not the pill of 0,0%, which keeps its flat trend", () => {
    const pill = chip(FLAT);
    expect(pill).toContain('data-kpi-delta="flat"');
    expect(pill).not.toContain("data-kpi-flat-sentence");
    const sentence = chip({ ...FLAT, against: "vs. setembro" });
    expect(sentence).toContain('data-kpi-delta="flat"');
    expect(sentence).toContain("data-kpi-flat-sentence");
  });

  it("is selected by that mark beside the note and before the detail of the row", () => {
    const tile = (props: { note?: string; warningDetail?: string }) =>
      renderToStaticMarkup(
        <KpiTile
          chip={<DeltaChip delta={FLAT} />}
          entity="sales"
          id="kpi"
          title="Vendas"
          value={null}
          {...props}
        />
      );
    expect(tile({ note: "3 vendas" })).toMatch(
      SELECTS_THE_SENTENCE_FOR_THE_NOTE
    );
    expect(tile({ warningDetail: "3 vendas" })).toMatch(
      SELECTS_THE_SENTENCE_FOR_THE_DETAIL
    );
  });
});
