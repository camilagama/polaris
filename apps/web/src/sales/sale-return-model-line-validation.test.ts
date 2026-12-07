import { describe, expect, it } from "vitest";
import {
  editRestocked,
  editReturned,
  initialReturnState,
  openReturn,
  type ReturnDraft,
  type ReturnLineDraft,
  validateReturnDraft,
} from "./sale-return-model";

function line(overrides: Partial<ReturnLineDraft> = {}): ReturnLineDraft {
  return {
    available: 3,
    label: "Camiseta",
    position: 0,
    restocked: "",
    restockedTouched: false,
    returned: "",
    ...overrides,
  };
}

function draft(
  lines: ReturnLineDraft[],
  rest: Partial<Omit<ReturnDraft, "lines">> = {}
): ReturnDraft {
  return { lines, reasonCode: "", reasonNote: "", ...rest };
}

const GOOD = line({ position: 0, restocked: "0", returned: "1" });

describe("a return line the person left blank or half filled", () => {
  it("leaves out a line whose quantity holds only spaces, as it does a blank one", () => {
    const { errors, input } = validateReturnDraft(
      draft([line({ returned: "   " })])
    );

    expect(errors.lines).toEqual({});
    expect(errors.items).toBe(
      "Informe a quantidade devolvida de pelo menos um item."
    );
    expect(input).toBeNull();
  });

  it("asks how many go back to stock when that field holds only spaces", () => {
    const typed = editRestocked(
      editReturned(
        openReturn(initialReturnState(), [
          {
            available: 3,
            label: "Camiseta",
            position: 0,
            restocked: 0,
            returned: 0,
            sold: 3,
          },
        ]),
        0,
        "2"
      ),
      0,
      "  "
    );
    const { errors } = validateReturnDraft(typed.draft);

    expect(errors.lines[0]).toEqual({
      restocked: "Informe quantos voltam ao estoque (0 se nenhum).",
    });
  });

  it("asks how many were returned when only the stock field was filled in, and only once it was touched", () => {
    const touched = validateReturnDraft(
      draft([line({ restocked: "1", restockedTouched: true })])
    );
    const untouched = validateReturnDraft(draft([line({ restocked: "1" })]));

    expect(touched.errors.lines[0]).toEqual({
      returned: "Informe quantos foram devolvidos.",
    });
    expect(untouched.errors.lines).toEqual({});
  });
});

describe("a return line with a quantity that cannot be taken", () => {
  it("names the broken line and does not also say that no item was filled in", () => {
    const { errors, input } = validateReturnDraft(
      draft([line({ restocked: "0", returned: "9" })])
    );

    expect(errors.lines[0]).toEqual({
      returned: "Informe de 1 a 3, sem vírgula.",
    });
    expect(errors.items).toBeUndefined();
    expect(input).toBeNull();
  });

  it("sends nothing when one line is good and another is broken", () => {
    const { errors, input } = validateReturnDraft(
      draft([GOOD, line({ position: 1, restocked: "0", returned: "9" })])
    );

    expect(errors.lines[0]).toBeUndefined();
    expect(errors.lines[1]).toEqual({
      returned: "Informe de 1 a 3, sem vírgula.",
    });
    expect(errors.items).toBeUndefined();
    expect(input).toBeNull();
  });
});
