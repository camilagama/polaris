import { describe, expect, it } from "vitest";
import { replaceConfirmationText } from "./media-commands-model";

describe("the confirmation of replacing an image, at the edges", () => {
  it("does not mention variants when none uses the image", () => {
    const text = replaceConfirmationText({ position: 2, variantCount: 0 });
    expect(text).toBe(
      "Substituir a imagem 2? Ela é removida do produto agora, para abrir lugar à nova, e você escolhe o arquivo em seguida. Se você desistir ou o envio falhar, o produto fica com uma imagem a menos."
    );
  });

  it("says the variants stop showing it when one uses it", () => {
    expect(replaceConfirmationText({ position: 2, variantCount: 1 })).toContain(
      " As variantes que a usam deixam de mostrá-la."
    );
  });
});
