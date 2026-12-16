import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import { allElements, byId, FakeDocument } from "./test-dom";
import { MAX_NOTE_LENGTH, textField } from "./views/privacy-form";

const ID = "campo-de-teste";

function mounted() {
  const dom = createDom(new FakeDocument() as unknown as Document);
  const field = textField(dom, ID, "Motivo", MAX_NOTE_LENGTH);
  const root = field.element as unknown as Parameters<typeof byId>[0];
  const counter = byId(root, `${ID}-contador`);
  const limitWarning = allElements(root).find((element) =>
    (element.getAttribute("class") ?? "").includes("sr-only")
  );
  if (limitWarning === undefined) {
    throw new Error("the field draws no limit warning");
  }
  return { counter, field, limitWarning };
}

describe("textField set and clear", () => {
  it("writes the value and counts it again with the counter of the field", () => {
    const { counter, field } = mounted();
    field.set("motivo curto");
    expect(field.control.value).toBe("motivo curto");
    expect(counter.textContent).toBe(`12 de ${MAX_NOTE_LENGTH} caracteres`);
  });

  it("counts code points, so 500 emoji are 500 and not 1000", () => {
    const { counter, field, limitWarning } = mounted();
    field.set("😀".repeat(MAX_NOTE_LENGTH));
    expect(counter.textContent).toBe(
      `${MAX_NOTE_LENGTH} de ${MAX_NOTE_LENGTH} caracteres`
    );
    expect(limitWarning.textContent).toBe("");
  });

  it("says the number and the limit warning for a text above the limit, and empties it when set back to a short one", () => {
    const { counter, field, limitWarning } = mounted();
    field.set("a".repeat(MAX_NOTE_LENGTH + 1));
    expect(counter.textContent).toBe(
      `${MAX_NOTE_LENGTH + 1} de ${MAX_NOTE_LENGTH} caracteres`
    );
    expect(limitWarning.textContent).toBe(
      `Motivo: passou do limite de ${MAX_NOTE_LENGTH} caracteres.`
    );
    field.set("ok");
    expect(counter.textContent).toBe(`2 de ${MAX_NOTE_LENGTH} caracteres`);
    expect(limitWarning.textContent).toBe("");
  });

  it("clear leaves the field empty and the counter at 0", () => {
    const { counter, field, limitWarning } = mounted();
    field.set("a".repeat(MAX_NOTE_LENGTH + 1));
    field.clear();
    expect(field.control.value).toBe("");
    expect(counter.textContent).toBe(`0 de ${MAX_NOTE_LENGTH} caracteres`);
    expect(limitWarning.textContent).toBe("");
  });
});
