import {
  CategoryNameError,
  MAX_CATEGORY_NAME_LENGTH,
  normalizeCategoryName,
} from "@polaris/domain/catalog/category";
import { describe, expect, it } from "vitest";
import {
  categoryActionNotice,
  categoryErrorMessage,
  categoryNameCountLabel,
  categoryNameIsTooLong,
} from "./categories-model";

const refusal = (code: string) => ({ code });

describe("the name of a category", () => {
  it("counts code points, so an emoji is one character", () => {
    expect(categoryNameCountLabel("Camisetas")).toBe("9/100 caracteres");
    expect(categoryNameCountLabel("👕".repeat(3))).toBe("3/100 caracteres");
  });

  it("says how far over the limit it is, and only then", () => {
    expect(categoryNameIsTooLong("a".repeat(100))).toBe(false);
    expect(categoryNameIsTooLong("a".repeat(101))).toBe(true);
    expect(categoryNameCountLabel("a".repeat(101))).toBe(
      "Limite de 100 caracteres excedido (101)."
    );
  });
});

describe("the limit of the name of a category", () => {
  const atLimit = "a".repeat(MAX_CATEGORY_NAME_LENGTH);
  const overLimit = "a".repeat(MAX_CATEGORY_NAME_LENGTH + 1);

  it("is the one the domain enforces: the limit passes, one more fails", () => {
    expect(normalizeCategoryName(atLimit)).toBe(atLimit);
    expect(() => normalizeCategoryName(overLimit)).toThrow(CategoryNameError);
  });

  it("is the one the counter shows: full at the limit, excess one past it", () => {
    expect(categoryNameIsTooLong(atLimit)).toBe(false);
    expect(categoryNameCountLabel(atLimit)).toBe(
      `${MAX_CATEGORY_NAME_LENGTH}/${MAX_CATEGORY_NAME_LENGTH} caracteres`
    );
    expect(categoryNameIsTooLong(overLimit)).toBe(true);
    expect(categoryNameCountLabel(overLimit)).toBe(
      `Limite de ${MAX_CATEGORY_NAME_LENGTH} caracteres excedido (${MAX_CATEGORY_NAME_LENGTH + 1}).`
    );
  });

  it("stays at 100", () => {
    expect(MAX_CATEGORY_NAME_LENGTH).toBe(100);
  });
});

describe("what the screen says when a call fails", () => {
  it("separates the name already in use from a state that changed", () => {
    expect(categoryErrorMessage(refusal("CONFLICT"), "create")).toBe(
      "Já existe uma categoria com esse nome nesta loja."
    );
    expect(categoryErrorMessage(refusal("CONFLICT"), "rename")).toBe(
      "Já existe uma categoria com esse nome nesta loja."
    );
    expect(categoryErrorMessage(refusal("CONFLICT"), "archive")).toBe(
      "O estado da categoria mudou. Atualize a lista e tente novamente."
    );
  });

  it("explains a removal that products block and a restore that cannot be", () => {
    expect(categoryErrorMessage(refusal("CONFLICT"), "delete")).toBe(
      "Desvincule os produtos desta categoria antes de excluí-la."
    );
    expect(categoryErrorMessage(refusal("CONFLICT"), "restore")).toBe(
      "Categorias excluídas não podem ser restauradas."
    );
  });

  it("never says the sentence about the session: the notice of the shell carries it", () => {
    expect(categoryErrorMessage(refusal("UNAUTHORIZED"))).toBe(
      "Não foi possível carregar as categorias."
    );
    expect(categoryErrorMessage(refusal("UNAUTHORIZED"), "create")).toBe(
      "A categoria não foi alterada."
    );
  });

  it("says a write the busy server did not confirm may have been saved, and a read keeps the old text", () => {
    const busy = {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: "server_busy" },
    };
    for (const action of [
      "create",
      "rename",
      "archive",
      "restore",
      "delete",
    ] as const) {
      expect(categoryErrorMessage(busy, action)).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
    }
    expect(categoryErrorMessage(busy)).toBe(
      "O catálogo está temporariamente indisponível. Tente novamente."
    );
  });

  it("says a write with a 503 of another reason may have been saved too, and a read keeps the old text", () => {
    const other = {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: "other" },
    };
    for (const action of [
      "create",
      "rename",
      "archive",
      "restore",
      "delete",
    ] as const) {
      expect(categoryErrorMessage(other, action)).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
    }
    expect(categoryErrorMessage(other)).toBe(
      "O catálogo está temporariamente indisponível. Tente novamente."
    );
  });

  it("falls back to a sentence that asks to try again", () => {
    expect(categoryErrorMessage(new Error("boom"), "delete")).toBe(
      "Não foi possível concluir a alteração. Tente novamente."
    );
    expect(categoryErrorMessage(refusal("SERVICE_UNAVAILABLE"))).toBe(
      "O catálogo está temporariamente indisponível. Tente novamente."
    );
  });
});

describe("the notice of an action that went through", () => {
  it("names the category and the effect", () => {
    expect(categoryActionNotice("archive", "Camisetas", true)).toBe(
      "Categoria “Camisetas” arquivada."
    );
    expect(categoryActionNotice("restore", "Camisetas", true)).toBe(
      "Categoria “Camisetas” restaurada."
    );
    expect(categoryActionNotice("delete", "Camisetas", true)).toBe(
      "Categoria “Camisetas” excluída."
    );
  });

  it("says when nothing changed", () => {
    expect(categoryActionNotice("archive", "Camisetas", false)).toBe(
      "A categoria “Camisetas” já estava nesse estado."
    );
  });
});
