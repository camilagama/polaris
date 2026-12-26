import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");

describe("o arranque do app", () => {
  it("descarta a marca de uma entrada recarregada antes de desenhar a primeira tela", () => {
    const forget = main.indexOf("forgetListReturnOnReload();");

    expect(forget).toBeGreaterThan(-1);
    expect(forget).toBeLessThan(main.indexOf("root.render(<App />);"));
  });
});
