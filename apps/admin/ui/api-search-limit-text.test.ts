import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "./api";

const freshApi = () => {
  vi.resetModules();
  return vi.importActual<typeof ApiModule>("./api");
};

afterEach(() => {
  vi.doUnmock("./search-limits");
  vi.resetModules();
});

describe("PROBLEM_TEXT.invalid", () => {
  it("com o limite de hoje, diz exatamente 100 caracteres", async () => {
    const { PROBLEM_TEXT } = await freshApi();

    expect(PROBLEM_TEXT.invalid).toBe(
      "A busca não foi aceita: use até 100 caracteres, sem caracteres de controle."
    );
  });

  it("monta o número a partir do limite de search-limits", async () => {
    vi.doMock("./search-limits", () => ({ MAX_QUERY_LENGTH: 80 }));

    const { PROBLEM_TEXT } = await freshApi();

    expect(PROBLEM_TEXT.invalid).toBe(
      "A busca não foi aceita: use até 80 caracteres, sem caracteres de controle."
    );
  });
});
