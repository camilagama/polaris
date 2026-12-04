// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import {
  ImportRowsTable,
  type ImportTableRow,
  type RowMarkTone,
} from "./import-rows-table";

/**
 * The rows of a file in the table of the preview and of the result: twenty at a time, the mark a word with an icon
 * (never a color alone), the name that came empty said as "(vazio)".
 */

afterEach(cleanup);

const SHOW_MORE = /Mostrar mais/;

const row = (n: number, overrides: Partial<ImportTableRow> = {}) => ({
  label: "Entra",
  name: `Produto ${n}`,
  reason: null,
  rowNumber: n + 1,
  tone: "entered" as RowMarkTone,
  ...overrides,
});

const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => row(index + 1));

const bodyRows = () =>
  screen.getAllByRole("row").filter((line) => !line.closest("thead"));

describe("ImportRowsTable: the pages", () => {
  it("shows twenty rows and grows by twenty until the last page, then the button goes", async () => {
    const user = userEvent.setup();
    render(
      <ImportRowsTable
        caption="Linhas do arquivo: Todas"
        markHeader="Situação"
        rows={rowsOf(47)}
      />
    );
    expect(bodyRows()).toHaveLength(20);
    await user.click(
      screen.getByRole("button", { name: "Mostrar mais 20 de 27" })
    );
    expect(bodyRows()).toHaveLength(40);
    await user.click(
      screen.getByRole("button", { name: "Mostrar mais 7 de 7" })
    );
    expect(bodyRows()).toHaveLength(47);
    expect(screen.queryByRole("button", { name: SHOW_MORE })).toBeNull();
  });

  it("has no button when the rows fit one page", () => {
    render(
      <ImportRowsTable
        caption="Linhas do arquivo: Todas"
        markHeader="Situação"
        rows={rowsOf(20)}
      />
    );
    expect(bodyRows()).toHaveLength(20);
    expect(screen.queryByRole("button", { name: SHOW_MORE })).toBeNull();
  });

  it("renders nothing, not even the header or the caption, with no rows", () => {
    const { container } = render(
      <ImportRowsTable
        caption="Linhas do arquivo: Todas"
        markHeader="Situação"
        rows={[]}
      />
    );
    expect(container.innerHTML).toBe("");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Linhas do arquivo: Todas")).toBeNull();
  });
});

describe("ImportRowsTable: the name", () => {
  it("says an empty name as (vazio) in muted text and keeps a name inside a bdi", () => {
    render(
      <ImportRowsTable
        caption="Linhas"
        markHeader="Situação"
        rows={[row(1, { name: "" }), row(2, { name: "Camiseta" })]}
      />
    );
    const [empty, named] = bodyRows();
    const emptyText = within(empty as HTMLElement).getByText("(vazio)");
    expect(emptyText.className).toContain("text-muted-foreground");
    expect(emptyText.closest("bdi")).toBeNull();
    const name = within(named as HTMLElement).getByText("Camiseta");
    expect(name.tagName).toBe("BDI");
    expect(within(named as HTMLElement).queryByText("(vazio)")).toBeNull();
  });
});

describe("ImportRowsTable: the header", () => {
  it.each(["Situação", "Motivo"])(
    "names the columns Linha, Nome and %s, each scope col",
    (markHeader) => {
      render(
        <ImportRowsTable
          caption="Linhas do arquivo"
          markHeader={markHeader}
          rows={rowsOf(1)}
        />
      );
      const headers = screen.getAllByRole("columnheader");
      expect(headers.map((header) => header.textContent)).toEqual([
        "Linha",
        "Nome",
        markHeader,
      ]);
      for (const header of headers) {
        expect(header.getAttribute("scope")).toBe("col");
      }
    }
  );

  it("gives the table the caption as its name, hidden from sight", () => {
    render(
      <ImportRowsTable
        caption="Linhas do arquivo: Com erro"
        markHeader="Situação"
        rows={rowsOf(1)}
      />
    );
    const table = screen.getByRole("table", {
      name: "Linhas do arquivo: Com erro",
    });
    const caption = within(table).getByText("Linhas do arquivo: Com erro");
    expect(caption.tagName).toBe("CAPTION");
    expect(caption.className).toContain("sr-only");
  });
});

describe("ImportRowsTable: the mark", () => {
  it.each([
    ["entered", "Entra"],
    ["left_out", "Já existe"],
    ["problem", "Erro"],
    ["warning", "Sem categoria"],
  ] as const)(
    "says %s with the word %s and an icon hidden from a screen reader",
    (tone, label) => {
      render(
        <ImportRowsTable
          caption="Linhas"
          markHeader="Situação"
          rows={[row(1, { label, tone })]}
        />
      );
      const mark = screen.getByText(label);
      const icon = mark.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
    }
  );

  it("draws a different icon for each of the four marks", () => {
    const tones: RowMarkTone[] = ["entered", "left_out", "problem", "warning"];
    render(
      <ImportRowsTable
        caption="Linhas"
        markHeader="Situação"
        rows={tones.map((tone, index) =>
          row(index + 1, { label: `Marca ${tone}`, tone })
        )}
      />
    );
    const drawings = tones.map(
      (tone) =>
        screen.getByText(`Marca ${tone}`).querySelector("svg")?.innerHTML
    );
    expect(new Set(drawings).size).toBe(4);
  });

  it("writes the reason under the mark only when it is not null or empty", () => {
    render(
      <ImportRowsTable
        caption="Linhas"
        markHeader="Motivo"
        rows={[
          row(1, {
            label: "Erro",
            reason: "Nome repetido na linha 2.",
            tone: "problem",
          }),
          row(2, { reason: null }),
          row(3, { reason: "" }),
        ]}
      />
    );
    const [withReason, nullReason, emptyReason] = bodyRows() as HTMLElement[];
    expect(
      within(withReason as HTMLElement).getByText("Nome repetido na linha 2.")
    ).not.toBeNull();
    for (const line of [nullReason, emptyReason]) {
      const cell = within(line as HTMLElement)
        .getByText("Entra")
        .closest("td");
      expect(cell?.textContent).toBe("Entra");
      expect(cell?.querySelector(".text-support")).toBeNull();
    }
  });
});
