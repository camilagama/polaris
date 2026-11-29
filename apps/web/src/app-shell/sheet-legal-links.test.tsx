// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SheetLegalLinks } from "./app-shell";

afterEach(cleanup);

describe("os links legais da folha Mais", () => {
  it.each(["Termos de Uso", "Política de Privacidade"])(
    "o nome de %s termina em (abre em outra aba)",
    (visible) => {
      render(<SheetLegalLinks />);
      const link = screen.getByRole("link", {
        name: `${visible} (abre em outra aba)`,
      });
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.textContent?.startsWith(visible)).toBe(true);
    }
  );
});
