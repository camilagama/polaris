import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MINUS_SIGN } from "@/lib/format";
import { MASKED_DOTS } from "@/lib/hidden-values";

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

// the server snapshot of the hook says "shown": the choice of the device is set here
vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const { DeltaChip } = await import("./kpi-card");

const BASIS = "em relação a setembro (1 a 14/09)";
const NAME = /aria-label="([^"]*)"/;
const VISIBLE = /data-kpi-delta-text="">(.*?)<\/span>(?:<\/span>)?/;

function chip(text: string, trend: "down" | "up", spoken: string) {
  return renderToStaticMarkup(
    <DeltaChip delta={{ basis: BASIS, money: true, spoken, text, trend }} />
  );
}

function textOf(markup: string): string {
  let out = "";
  let inTag = false;
  for (const char of markup) {
    if (char === "<") {
      inTag = true;
    } else if (char === ">") {
      inTag = false;
    } else if (!inTag) {
      out += char;
    }
  }
  return out;
}

const visibleOf = (markup: string) => textOf(VISIBLE.exec(markup)?.[1] ?? "");
const down = () => chip(`${MINUS_SIGN}R$ 12,00`, "down", "caiu R$ 12,00");
const up = () => chip("+R$ 12,00", "up", "subiu R$ 12,00");

describe("the sign of a chip in reais", () => {
  describe("with the values hidden", () => {
    beforeEach(() => {
      hiddenValues.hidden = true;
    });

    it("a fall keeps the minus sign (U+2212) right before the hidden amount", () => {
      const markup = down();
      expect(visibleOf(markup)).toBe(`${MINUS_SIGN}R$ ${MASKED_DOTS}`);
      expect(visibleOf(markup)).not.toContain("12");
    });

    it("the minus sign and the amount share one box, with no gap between them", () => {
      const markup = down();
      const inner = VISIBLE.exec(markup)?.[1] ?? "";
      expect(inner.startsWith(`<span>${MINUS_SIGN}<`)).toBe(true);
      expect(textOf(inner).startsWith(`${MINUS_SIGN}R$`)).toBe(true);
    });

    it("a rise keeps the plus sign", () => {
      expect(visibleOf(up())).toBe(`+R$ ${MASKED_DOTS}`);
    });

    it("the name of the chip does not change and does not carry the amount", () => {
      expect(NAME.exec(down())?.[1]).toBe(`caiu valor escondido ${BASIS}`);
      expect(NAME.exec(up())?.[1]).toBe(`subiu valor escondido ${BASIS}`);
    });
  });

  describe("with the values shown", () => {
    beforeEach(() => {
      hiddenValues.hidden = false;
    });

    it("a fall shows the minus sign once", () => {
      const seen = visibleOf(down());
      expect(seen).toBe(`${MINUS_SIGN}R$ 12,00`);
      expect(seen.split(MINUS_SIGN)).toHaveLength(2);
    });

    it("a rise shows the plus sign once", () => {
      expect(visibleOf(up())).toBe("+R$ 12,00");
    });

    it("the name of the chip is the words and the basis", () => {
      expect(NAME.exec(down())?.[1]).toBe(`caiu R$ 12,00 ${BASIS}`);
      expect(NAME.exec(up())?.[1]).toBe(`subiu R$ 12,00 ${BASIS}`);
    });
  });
});
