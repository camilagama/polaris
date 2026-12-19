// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";
import { EXPORT_SUPPORT_TEXT } from "./data-export-model";

const calls = {
  list: vi.fn<DataExportCalls["list"]>(() => new Promise(() => undefined)),
  listRefusal: vi.fn(() => ""),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = () => "";
const FILE_FORMAT_LABEL = "Arquivo completo (para técnico ou outro sistema)";

afterEach(cleanup);

function renderCards() {
  render(
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online
      timeZone="America/Sao_Paulo"
    />
  );
}

describe("Seus dados: no lone word on the last line", () => {
  it("balances the support paragraph of Pedir cópia", () => {
    renderCards();
    expect(screen.getByText(EXPORT_SUPPORT_TEXT).classList).toContain(
      "text-pretty"
    );
  });

  it("balances the label of the complete-file choice and keeps its name", () => {
    renderCards();
    expect(
      screen.getByRole("checkbox", { name: FILE_FORMAT_LABEL })
    ).toBeTruthy();
    const label = document.querySelector<HTMLLabelElement>(
      'label[for="data-export-format-json"]'
    );
    expect(label?.textContent).toBe(FILE_FORMAT_LABEL);
    expect(label?.classList).toContain("text-pretty");
  });
});
