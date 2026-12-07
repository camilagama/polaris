import { describe, expect, it } from "vitest";
import { validateSetup } from "./organization-setup-model";

describe("the zone of the store typed in the first access", () => {
  it("is called not recognized at 64 characters and too long at 65", () => {
    expect(
      validateSetup({ name: "Loja", timezone: "A".repeat(64) }).errors.timezone
    ).toBe("Horário não reconhecido. Escolha um da lista.");
    expect(
      validateSetup({ name: "Loja", timezone: "A".repeat(65) }).errors.timezone
    ).toBe("Use no máximo 64 caracteres.");
  });
});

describe("the data that opens the store", () => {
  it.each([
    ["the name is missing", { name: "  ", timezone: "America/Sao_Paulo" }],
    ["the zone is missing", { name: "Loja", timezone: "  " }],
    ["the zone is not one", { name: "Loja", timezone: "Marte/Olympus" }],
  ])("is not handed over when %s", (_label, draft) => {
    expect(validateSetup(draft).input).toBeNull();
  });

  it("is handed over without the spaces around it when both are right", () => {
    expect(
      validateSetup({ name: "  Loja  ", timezone: " America/Manaus " })
    ).toEqual({
      errors: {},
      input: { name: "Loja", timezone: "America/Manaus" },
    });
  });
});
