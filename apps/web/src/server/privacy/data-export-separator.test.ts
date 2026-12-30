import { describe, expect, it, vi } from "vitest";

const reader = vi.hoisted(() => ({
  describeDataset: vi.fn(),
  readDatasetPage: vi.fn(),
  readImagePage: vi.fn(),
}));

vi.mock("@polaris/db/export-datasets", () => ({
  EXPORT_DATASETS: [{ name: "alfa", table: "alfa_table" }],
  ORGANIZATION_TABLE: "alfa_table",
}));
vi.mock("@polaris/db/export-reader", () => reader);

const { collectExport } = await import("./data-export-build");

describe("the CSV of the data copy", () => {
  it("stays separated by comma: a cell with a semicolon goes without quotes, one with a comma with them", async () => {
    reader.describeDataset.mockResolvedValue({
      columns: ["ponto_e_virgula", "virgula"],
      keyColumns: [{ name: "id", type: "text" }],
      readable: ["ponto_e_virgula", "virgula"],
      select: "",
    });
    reader.readDatasetPage.mockResolvedValue({
      next: null,
      rows: [{ ponto_e_virgula: "Ana; filha", virgula: "Ana, filha" }],
    });

    const collected = await collectExport({} as never, "org_1", ["csv"]);

    const [entry] = collected.entries;
    // the byte-order mark is kept: decoding with the default options would drop it
    expect(
      new TextDecoder("utf-8", { ignoreBOM: true }).decode(entry?.bytes)
    ).toBe('\uFEFFponto_e_virgula,virgula\r\nAna; filha,"Ana, filha"\r\n');
  });
});
