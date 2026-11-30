// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mapStockError } from "./stock-command-model";
import { FailureNotice } from "./stock-panel-fields";

afterEach(cleanup);

describe("a falha de um movimento de estoque", () => {
  it("é o aviso de erro padrão: frase, ícone de erro e quebra livre da frase", () => {
    const failure = mapStockError("write_off", new Error("sem resposta"));
    render(<FailureNotice failure={failure} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(failure.message);
    const icon = alert.querySelector("svg.lucide-circle-alert");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
    expect(alert.querySelector("svg.lucide-circle-check")).toBeNull();
    expect(
      alert
        .querySelector("[data-slot='alert-description']")
        ?.classList.contains("[overflow-wrap:anywhere]")
    ).toBe(true);
  });
});
