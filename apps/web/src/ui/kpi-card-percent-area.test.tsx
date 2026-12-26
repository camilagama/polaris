import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decimalCommaPullEm } from "./figure";
import { HeroPercent, PERCENT_SIGN_EM } from "./kpi-card";
import { MONO_ADVANCE_EM } from "./money";

const FIT_IN_CQW = /min\(var\(--text-value-lg\), ([\d.]+)cqw\)/;
const AREA_PX = 136;

describe("a letra de um percentual longo no cartão", () => {
  it("encolhe só o necessário: o número ocupa quase toda a área, sem passar dela", () => {
    const figure = "−5.540,38";
    const markup = renderToStaticMarkup(
      <HeroPercent text={`${figure}%`} tile />
    );
    const size = (Number(FIT_IN_CQW.exec(markup)?.[1]) / 100) * AREA_PX;
    const width =
      ((figure.length + PERCENT_SIGN_EM) * MONO_ADVANCE_EM -
        decimalCommaPullEm(figure)) *
      size;
    expect(width).toBeLessThanOrEqual(AREA_PX);
    expect(width).toBeGreaterThan(AREA_PX * 0.92);
  });
});
