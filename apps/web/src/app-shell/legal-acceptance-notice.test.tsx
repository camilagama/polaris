// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { markUnsentWork } from "../lib/unsent-work";
import { LegalAcceptanceNotice } from "./legal-acceptance-notice";

let release: () => void = () => undefined;

afterEach(() => {
  act(release);
  release = () => undefined;
  cleanup();
});

describe("o aviso de aceite pendente", () => {
  it("com trabalho não enviado, Ler e aceitar abre outra aba e o nome termina em (abre em outra aba)", () => {
    act(() => {
      release = markUnsentWork("teste");
    });
    render(<LegalAcceptanceNotice />);
    const link = screen.getByRole("link", {
      name: "Ler e aceitar (abre em outra aba)",
    });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("aria-describedby")).toBe(
      "legal-acceptance-notice-hint"
    );
  });

  it("sem trabalho não enviado, o link abre na mesma aba e não traz a dica", () => {
    render(<LegalAcceptanceNotice />);
    const link = screen.getByRole("link", { name: "Ler e aceitar" });
    expect(link.getAttribute("target")).toBeNull();
  });
});
