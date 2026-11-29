// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mapStockError } from "./stock-command-model";
import { FailureNotice } from "./stock-panel-fields";

afterEach(cleanup);

describe("a falha de um movimento de estoque", () => {
  it("é um aviso de erro com a frase e o ícone da regra", () => {
    const failure = mapStockError("write_off", new Error("sem resposta"));
    render(<FailureNotice failure={failure} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(failure.message);
    expect(alert.querySelector("svg[aria-hidden='true']")).not.toBeNull();
  });
});
