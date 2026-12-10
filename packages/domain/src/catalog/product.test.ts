import { describe, expect, it } from "vitest";
import {
  deriveProductLifecycle,
  hasForbiddenProductText,
  InvalidVariantListPriceError,
  isBlankProductName,
  normalizeProductDescription,
  normalizeProductName,
  normalizeVariantListPrice,
  PRODUCT_DELETE_LIMIT_PER_HOUR,
  PRODUCT_DELETE_WINDOW_SECONDS,
  ProductDeleteRateLimitedError,
  ProductDescriptionError,
  ProductLifecycleError,
  ProductNameError,
  transitionProductLifecycle,
} from "./product";

const AT = new Date("2026-11-19T15:00:00.000Z");

describe("product rules", () => {
  it("trims a product name and rejects blank input", () => {
    expect(normalizeProductName("  Bolsa  ")).toBe("Bolsa");
    expect(() => normalizeProductName("  \t ")).toThrow(ProductNameError);
  });

  it("treats blank optional descriptions as absent", () => {
    expect(normalizeProductDescription("  ")).toBeNull();
    expect(normalizeProductDescription("  Tecido natural  ")).toBe(
      "Tecido natural"
    );
    expect(normalizeProductDescription(null)).toBeNull();
  });

  it("derives active, archived, and terminal deleted lifecycle states", () => {
    expect(deriveProductLifecycle(null, null)).toBe("active");
    expect(deriveProductLifecycle(AT, null)).toBe("archived");
    expect(deriveProductLifecycle(AT, AT)).toBe("deleted");
  });

  it("supports reversible archive and restore before terminal deletion", () => {
    expect(transitionProductLifecycle("active", "archive")).toEqual({
      changed: true,
      lifecycle: "archived",
    });
    expect(transitionProductLifecycle("archived", "archive")).toEqual({
      changed: false,
      lifecycle: "archived",
    });
    expect(transitionProductLifecycle("archived", "restore")).toEqual({
      changed: true,
      lifecycle: "active",
    });
    expect(transitionProductLifecycle("active", "restore")).toEqual({
      changed: false,
      lifecycle: "active",
    });
    expect(() => transitionProductLifecycle("active", "delete")).toThrow(
      ProductLifecycleError
    );
    expect(transitionProductLifecycle("archived", "delete")).toEqual({
      changed: true,
      lifecycle: "deleted",
    });
    expect(transitionProductLifecycle("deleted", "delete")).toEqual({
      changed: false,
      lifecycle: "deleted",
    });
    expect(() => transitionProductLifecycle("deleted", "restore")).toThrow(
      ProductLifecycleError
    );
    expect(() => transitionProductLifecycle("deleted", "archive")).toThrow(
      ProductLifecycleError
    );
  });
});

describe("product text limits", () => {
  it("bounds name and description", () => {
    expect(normalizeProductName("n".repeat(200))).toHaveLength(200);
    expect(() => normalizeProductName("n".repeat(201))).toThrow(
      ProductNameError
    );
    expect(normalizeProductDescription("d".repeat(5000))).toHaveLength(5000);
    expect(() => normalizeProductDescription("d".repeat(5001))).toThrow(
      ProductDescriptionError
    );
  });
});

describe("forbidden characters in product text", () => {
  // the control characters but the tab and the line breaks (U+0000 PostgreSQL refuses in text) and the
  // controls that turn the direction of the text
  const forbidden = [
    "\u0000",
    "\u0001",
    "\u0008",
    "\u000B",
    "\u000C",
    "\u000E",
    "\u001B",
    "\u001F",
    "\u007F",
    "\u202A",
    "\u202B",
    "\u202C",
    "\u202D",
    "\u202E",
    "\u2066",
    "\u2067",
    "\u2068",
    "\u2069",
    // the marks of the direction, through the Unicode class Bidi_Control
    "\u061C",
    "\u200E",
    "\u200F",
  ];

  it.each(forbidden)("refuses %j in a name and in a description", (char) => {
    expect(() => normalizeProductName(`Bolsa${char}azul`)).toThrow(
      ProductNameError
    );
    expect(() => normalizeProductDescription(`Lona${char}forte`)).toThrow(
      ProductDescriptionError
    );
  });

  it.each(["\u200B", "\u200C\u200D", " \u2060 ", "\uFEFF", "\u200B \u200B"])(
    "refuses a name of only characters of zero width (%j)",
    (name) => {
      expect(() => normalizeProductName(name)).toThrow(ProductNameError);
    }
  );

  it("keeps a character of zero width inside a name that shows something", () => {
    // the joiner of an emoji, and a break opportunity inside a long word
    expect(normalizeProductName("Bolsa \u{1F469}\u200D\u{1F4BB}")).toBe(
      "Bolsa \u{1F469}\u200D\u{1F4BB}"
    );
    expect(normalizeProductName("\u200BBolsa")).toBe("\u200BBolsa");
    expect(normalizeProductDescription("\u200B")).toBe("\u200B");
  });

  it.each(["\t", "\n", "\r"])(
    "refuses %j inside a name, which is one line",
    (char) => {
      expect(() => normalizeProductName(`Bolsa${char}azul`)).toThrow(
        ProductNameError
      );
    }
  );

  it("keeps the neighbours of the forbidden ranges and the text as it came", () => {
    expect(normalizeProductName("Bolsa \u202F \u2029 \u2065 \u2070 x")).toBe(
      "Bolsa \u202F \u2029 \u2065 \u2070 x"
    );
    // a formula or HTML is text: nothing is neutralized on the way in
    expect(normalizeProductName("=SOMA(A1)")).toBe("=SOMA(A1)");
    expect(normalizeProductName("<script>x</script>")).toBe(
      "<script>x</script>"
    );
    expect(normalizeProductDescription("linha 1\nlinha 2\tfim")).toBe(
      "linha 1\nlinha 2\tfim"
    );
  });
});

describe("hasForbiddenProductText", () => {
  it.each([
    ["a control character", "a\u0007b"],
    ["delete", "\u007F"],
    ["a right-to-left override", "\u202E"],
    ["a left-to-right isolate", "\u2066"],
    ["the null character, first of the controls", "\u0000"],
    [
      "the vertical tab, between the line feed and the carriage return",
      "\u000B",
    ],
    ["the form feed, between the line feed and the carriage return", "\u000C"],
    ["the unit separator, last of the C0 controls", "\u001F"],
    ["the Arabic letter mark", "\u061C"],
    ["the left-to-right mark", "\u200E"],
  ])("refuses %s", (_label, text) => {
    expect(hasForbiddenProductText(text)).toBe(true);
  });

  it.each([
    ["a tab", "a\tb"],
    ["a line feed", "a\nb"],
    ["a carriage return", "a\rb"],
    ["accented letters", "caf\u00E9"],
    ["an empty text", ""],
    ["the space, first after the C0 controls", "\u0020"],
    ["the first C1 control, after delete", "\u0080"],
    ["the character before the Arabic letter mark", "\u061B"],
    ["the character after the Arabic letter mark", "\u061D"],
    ["the zero width joiner, next to the direction marks", "\u200D"],
    ["the character before the first embedding control", "\u2029"],
  ])("allows %s", (_label, text) => {
    expect(hasForbiddenProductText(text)).toBe(false);
  });
});

describe("isBlankProductName", () => {
  it.each([
    ["an empty name", ""],
    ["only spaces", "   "],
    ["only zero-width characters", "\u200B\uFEFF"],
    ["spaces around a word joiner", " \u2060 "],
  ])("sees %s as blank", (_label, name) => {
    expect(isBlankProductName(name)).toBe(true);
  });

  it.each([
    ["a letter", "a"],
    ["a letter after a zero-width space", "\u200Ba"],
    [
      "an emoji family joined by zero-width joiners",
      "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}",
    ],
  ])("sees %s as shown", (_label, name) => {
    expect(isBlankProductName(name)).toBe(false);
  });
});

describe("variant list price", () => {
  it("is optional and normalized to two decimals", () => {
    expect(normalizeVariantListPrice(null)).toBeNull();
    expect(normalizeVariantListPrice(undefined)).toBeNull();
    expect(normalizeVariantListPrice(" 49.9 ")).toBe("49.90");
    expect(normalizeVariantListPrice("0")).toBe("0.00");
    expect(normalizeVariantListPrice("1200")).toBe("1200.00");
    expect(normalizeVariantListPrice("007.50")).toBe("7.50");
  });

  it("rejects negatives, extra decimals, notation and huge amounts", () => {
    for (const price of [
      "-1",
      "1.234",
      "abc",
      "",
      " ",
      "1e3",
      "1,50",
      "$5",
      "1234567890123456",
      ".5",
    ]) {
      expect(() => normalizeVariantListPrice(price)).toThrow(
        InvalidVariantListPriceError
      );
    }
  });
});

describe("product deletion cap", () => {
  it("keeps the hourly cap in one constant that the refusal carries", () => {
    expect(PRODUCT_DELETE_LIMIT_PER_HOUR).toBe(50);
    expect(PRODUCT_DELETE_WINDOW_SECONDS).toBe(3600);
    const error = new ProductDeleteRateLimitedError(1234.2);
    expect(error.code).toBe("product_delete_rate_limited");
    expect(error.limit).toBe(PRODUCT_DELETE_LIMIT_PER_HOUR);
    expect(error.retryAfterSeconds).toBe(1235);
  });

  it("never tells the caller to retry in less than a second", () => {
    expect(new ProductDeleteRateLimitedError(0).retryAfterSeconds).toBe(1);
    expect(new ProductDeleteRateLimitedError(-5).retryAfterSeconds).toBe(1);
    expect(
      new ProductDeleteRateLimitedError(Number.NaN).retryAfterSeconds
    ).toBe(1);
  });

  it("keeps a deleted product as no change, so a replay never spends the cap", () => {
    expect(transitionProductLifecycle("deleted", "delete").changed).toBe(false);
  });
});
