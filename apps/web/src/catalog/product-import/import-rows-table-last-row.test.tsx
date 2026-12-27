// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ImportRowsTable, type ImportTableRow } from "./import-rows-table";

afterEach(cleanup);

const rows: ImportTableRow[] = Array.from({ length: 21 }, (_, index) => ({
  label: "Entra",
  name: `Produto ${index + 1}`,
  reason: null,
  rowNumber: index + 2,
  tone: "entered",
}));

describe("ImportRowsTable: uma linha além da primeira página", () => {
  it("oferece a que sobrou e a mostra", () => {
    render(
      <ImportRowsTable caption="Linhas" markHeader="Situação" rows={rows} />
    );
    expect(screen.queryByText("Produto 21")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Mostrar mais 1 de 1" })
    );
    expect(screen.getByText("Produto 21")).toBeTruthy();
  });
});
