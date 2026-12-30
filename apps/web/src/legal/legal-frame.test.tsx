// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegalLoadFailure, LegalLoading } from "./legal-frame";

function links() {
  return screen
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

afterEach(() => {
  cleanup();
});

describe("a moldura da página legal sem o texto", () => {
  it("na espera, o único link é a marca, que leva ao início", () => {
    render(<LegalLoading document="privacy" />);

    expect(links()).toEqual([["Polaris", "/"]]);
  });

  it("na falha, mantém o título do documento e a marca como único link", () => {
    render(
      <LegalLoadFailure document="privacy" offline={false} onRetry={vi.fn()} />
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Política de Privacidade"
    );
    expect(links()).toEqual([["Polaris", "/"]]);
  });

  it("na falha, o foco vai para o aviso", () => {
    render(
      <LegalLoadFailure document="terms" offline={false} onRetry={vi.fn()} />
    );

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("Tentar novamente pede uma nova tentativa", async () => {
    const retry = vi.fn();
    render(
      <LegalLoadFailure document="terms" offline={false} onRetry={retry} />
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(retry).toHaveBeenCalledTimes(1);
  });
});
