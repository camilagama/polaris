import { describe, expect, it } from "vitest";
import {
  type ActivationNoticeVariant,
  activationStoreName,
  renderActivationNoticeEmail,
} from "./activation-notice-email";

const LONG_NAME = "Ateliê de Cerâmica da Vovó Joana";
const CUT_NAME = "Ateliê de Cerâmica da Vo…";
const RIGHT_TO_LEFT = String.fromCodePoint(0x20_2e);
const ZERO_WIDTH = String.fromCodePoint(0x20_0b);

// every control that can turn the direction of the text around it
const BIDI_CONTROLS = [
  0x06_1c, 0x20_0e, 0x20_0f, 0x20_2a, 0x20_2b, 0x20_2c, 0x20_2d, 0x20_2e,
  0x20_66, 0x20_67, 0x20_68, 0x20_69,
].map((code) => String.fromCodePoint(code));

const VARIANTS: readonly ActivationNoticeVariant[] = [
  "a1",
  "a2_s0",
  "a2_s1",
  "a3_s0",
  "a3_s1",
];

// the variants that also name the store in the first paragraph and in the preview, each in its own sentence
const FIRST_SENTENCE: Partial<Record<ActivationNoticeVariant, string>> = {
  a1: `A loja ${CUT_NAME} já está criada.`,
  a3_s0: `Faz alguns dias que a loja ${CUT_NAME} foi criada`,
  a3_s1: `Faz alguns dias que a loja ${CUT_NAME} foi criada`,
};

function render(variant: ActivationNoticeVariant, store: string) {
  return renderActivationNoticeEmail({
    appBaseUrl: "https://app.exemplo.app",
    store,
    supportEmail: "suporte@exemplo.app",
    unsubscribeToken: "dXNlcl9hdXJvcmE.c2lnbmF0dXJlLW5vdC1yZWFs",
    variant,
  });
}

function renderEach(
  variants: readonly ActivationNoticeVariant[],
  store: string
) {
  return Promise.all(
    variants.map(async (variant) => ({
      ...(await render(variant, store)),
      variant,
    }))
  );
}

// what the person reads: React splits a sentence with a value in it with an empty comment
function visible(part: string): string {
  return part.replaceAll("<!-- -->", "").replaceAll(/\s+/g, " ");
}

describe("the store's name as the person reads it in a tips e-mail", () => {
  it("is cut in the footer of every variant, in the HTML and in the plain text", async () => {
    for (const { html, text, variant } of await renderEach(
      VARIANTS,
      LONG_NAME
    )) {
      for (const part of [visible(html), visible(text)]) {
        expect(part, variant).toContain(
          `porque criou a loja ${CUT_NAME} no Polaris`
        );
        expect(part, variant).not.toContain(LONG_NAME);
      }
    }
  });

  it("is cut in the first sentence too, where the e-mail names the store on top", async () => {
    const onTop = VARIANTS.filter((variant) => variant in FIRST_SENTENCE);
    expect(onTop).toEqual(["a1", "a3_s0", "a3_s1"]);
    for (const { html, text, variant } of await renderEach(onTop, LONG_NAME)) {
      for (const part of [visible(html), visible(text)]) {
        expect(part, variant).toContain(FIRST_SENTENCE[variant]);
      }
    }
  });

  it("never carries a control that turns the text around, in the HTML or in the plain text", async () => {
    for (const { html, text, variant } of await renderEach(
      VARIANTS,
      `Loja ${RIGHT_TO_LEFT}Aurora`
    )) {
      for (const part of [visible(html), visible(text)]) {
        expect(part, variant).toContain("a loja Loja Aurora no Polaris");
        expect(part, variant).not.toContain(RIGHT_TO_LEFT);
      }
    }
  });

  it("loses each of the bidirectional controls", () => {
    for (const control of BIDI_CONTROLS) {
      expect(
        activationStoreName(`Loja ${control}Aurora`),
        `U+${control.codePointAt(0)?.toString(16)}`
      ).toBe("Loja Aurora");
    }
  });

  it("is refused when nothing of it can be seen: Hangul fillers, or a space between zero widths", () => {
    for (const blank of ["\u115f", "\u1160", `${ZERO_WIDTH} ${ZERO_WIDTH}`]) {
      expect(() => activationStoreName(blank)).toThrow(
        "activation_notice_store_missing"
      );
    }
  });
});
