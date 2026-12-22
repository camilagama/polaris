import { ZipBuilder, zipEntryOverhead } from "@polaris/domain/privacy/zip";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  datasets: [] as { name: string; table: string }[],
  maxData: 16 * 1024 * 1024,
  maxImages: 400,
  partBytes: 32 * 1024 * 1024,
}));

const reader = vi.hoisted(() => ({
  describeDataset: vi.fn(),
  readDatasetPage: vi.fn(),
  readImagePage: vi.fn(),
}));

vi.mock("@polaris/db/export-datasets", () => ({
  get EXPORT_DATASETS() {
    return state.datasets;
  },
  ORGANIZATION_TABLE: "alfa_table",
}));
vi.mock("@polaris/db/export-reader", () => reader);
vi.mock("@polaris/domain/privacy/data-export", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@polaris/domain/privacy/data-export")
    >();
  return {
    ...actual,
    get EXPORT_IMAGE_PART_BYTES() {
      return state.partBytes;
    },
    get MAX_EXPORT_DATA_BYTES() {
      return state.maxData;
    },
    get MAX_EXPORT_IMAGES() {
      return state.maxImages;
    },
  };
});

const { buildImageParts, collectExport, ExportTooLargeError } = await import(
  "./data-export-build"
);

const encoder = new TextEncoder();
const decoder = new TextDecoder("latin1");
const transaction = {} as never;

const alfa = { name: "alfa", table: "alfa_table" };
const beta = { name: "beta", table: "beta_table" };

function row(table: string, index: number) {
  return { id: `${table}-${index}`, nome: `Nome ${index}` };
}

function serve(pagesByTable: Record<string, number>) {
  const served = new Map<string, number>();
  reader.describeDataset.mockImplementation(() =>
    Promise.resolve({
      columns: ["id", "nome"],
      keyColumns: [{ name: "id", type: "text" }],
      readable: ["id", "nome"],
      select: "",
    })
  );
  reader.readDatasetPage.mockImplementation(
    (_tx: unknown, _org: string, dataset: { table: string }) => {
      const count = (served.get(dataset.table) ?? 0) + 1;
      served.set(dataset.table, count);
      return Promise.resolve({
        next:
          count >= (pagesByTable[dataset.table] ?? 1) ? null : [`k${count}`],
        rows: [row(dataset.table, count)],
      });
    }
  );
}

const jsonLine = (table: string, index: number) =>
  JSON.stringify(row(table, index));

beforeEach(() => {
  vi.clearAllMocks();
  reader.describeDataset.mockReset();
  reader.readDatasetPage.mockReset();
  reader.readImagePage.mockReset();
  state.datasets = [alfa];
  state.maxData = 16 * 1024 * 1024;
  state.maxImages = 400;
  state.partBytes = 32 * 1024 * 1024;
});

describe("the text of the files of a copy", () => {
  it("writes the JSON one row to a line, each followed by a comma, and the CSV from its own rows when only the CSV was asked", async () => {
    serve({ alfa_table: 2 });

    const json = await collectExport(transaction, "org_1", ["json"]);
    expect(decoder.decode(json.entries[0]?.bytes)).toBe(
      `[\n${jsonLine("alfa_table", 1)},\n${jsonLine("alfa_table", 2)}\n]\n`
    );

    serve({ alfa_table: 2 });
    const csv = await collectExport(transaction, "org_1", ["csv"]);
    const text = new TextDecoder().decode(csv.entries[0]?.bytes);
    expect(text).toContain("alfa_table-1,Nome 1\r\n");
    expect(text).toContain("alfa_table-2,Nome 2\r\n");
  });
});

describe("the ceiling of the data of a copy", () => {
  it("stops reading pages as soon as the text read is past what is left of the ceiling, counting the JSON", async () => {
    serve({ alfa_table: 3 });
    state.maxData = jsonLine("alfa_table", 1).length;

    await expect(
      collectExport(transaction, "org_1", ["json"])
    ).rejects.toBeInstanceOf(ExportTooLargeError);

    expect(reader.readDatasetPage).toHaveBeenCalledTimes(2);
  });

  it("stops reading pages once past the ceiling, counting the CSV alone when only the CSV was asked", async () => {
    serve({ alfa_table: 3 });
    const csvLine = "alfa_table-1,Nome 1\r\n";
    state.maxData = csvLine.length;

    await expect(
      collectExport(transaction, "org_1", ["csv"])
    ).rejects.toBeInstanceOf(ExportTooLargeError);

    expect(reader.readDatasetPage).toHaveBeenCalledTimes(2);
  });

  it("keeps a file that is exactly the ceiling", async () => {
    serve({ alfa_table: 1 });
    state.maxData = encoder.encode(
      `[\n${jsonLine("alfa_table", 1)}\n]\n`
    ).length;

    const collected = await collectExport(transaction, "org_1", ["json"]);

    expect(collected.entries).toHaveLength(1);
  });

  it("adds up the files already held: two files that together pass the ceiling fail even if each fits", async () => {
    state.datasets = [alfa, beta];
    serve({ alfa_table: 1, beta_table: 1 });
    const fileOf = (table: string) =>
      encoder.encode(`[\n${jsonLine(table, 1)}\n]\n`).length;
    state.maxData = fileOf("alfa_table") + fileOf("beta_table") - 1;

    await expect(
      collectExport(transaction, "org_1", ["json"])
    ).rejects.toBeInstanceOf(ExportTooLargeError);
  });

  it("gives the next table only what is left of the ceiling after the files already held", async () => {
    state.datasets = [alfa, beta];
    serve({ alfa_table: 1, beta_table: 3 });
    const first = encoder.encode(`[\n${jsonLine("alfa_table", 1)}\n]\n`).length;
    state.maxData = first + jsonLine("beta_table", 1).length - 1;

    await expect(
      collectExport(transaction, "org_1", ["json"])
    ).rejects.toBeInstanceOf(ExportTooLargeError);

    const betaReads = reader.readDatasetPage.mock.calls.filter(
      (call) => (call[2] as { table: string }).table === "beta_table"
    );
    expect(betaReads).toHaveLength(1);
  });
});

describe("the reading of the images of a copy", () => {
  const image = (index: number) => ({
    assetId: `a${index}`,
    byteSize: 1,
    storageKey: `media/a${index}.webp`,
  });

  it("asks for pages of 500 and continues after the last image of a full page", async () => {
    state.maxImages = 1000;
    reader.readImagePage
      .mockResolvedValueOnce(Array.from({ length: 500 }, (_, i) => image(i)))
      .mockResolvedValueOnce([image(500), image(501)]);

    const collected = await collectExport(transaction, "org_1", ["images"]);

    expect(collected.images).toHaveLength(502);
    expect(reader.readImagePage).toHaveBeenCalledTimes(2);
    expect(reader.readImagePage.mock.calls[0]?.slice(2)).toEqual([null, 500]);
    expect(reader.readImagePage.mock.calls[1]?.slice(2)).toEqual(["a499", 500]);
  });

  it("accepts exactly the most images a run can read and refuses one more", async () => {
    state.maxImages = 3;
    reader.readImagePage.mockResolvedValueOnce([image(0), image(1), image(2)]);
    const collected = await collectExport(transaction, "org_1", ["images"]);
    expect(collected.images).toHaveLength(3);

    reader.readImagePage.mockResolvedValueOnce([
      image(0),
      image(1),
      image(2),
      image(3),
    ]);
    await expect(
      collectExport(transaction, "org_1", ["images"])
    ).rejects.toBeInstanceOf(ExportTooLargeError);
  });
});

describe("the parts of the images of a copy", () => {
  const generatedAt = new Date("2026-10-17T12:00:00.000Z");
  const INDEX_RESERVE = 256 * 1024;

  function images(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      assetId: `asset${index}`,
      byteSize: 10 + index,
      storageKey: `media/asset${index}.webp`,
    }));
  }

  function bucketOf(missing: string[] = []) {
    return {
      get: vi.fn((key: string) =>
        Promise.resolve(
          missing.includes(key)
            ? null
            : ({
                arrayBuffer: () =>
                  Promise.resolve(new Uint8Array(10).buffer as ArrayBuffer),
              } as never)
        )
      ),
    };
  }

  function sinkOf() {
    const parts: { bytes: Uint8Array; name: string; ordinal: number }[] = [];
    return {
      parts,
      sink: {
        store: (part: { bytes: Uint8Array; name: string; ordinal: number }) => {
          parts.push(part);
          return Promise.resolve();
        },
      },
    };
  }

  function boundary() {
    const first = new ZipBuilder();
    first.add("imagens/asset0.webp", new Uint8Array(10));
    return (
      first.size + 10 + zipEntryOverhead("imagens/asset1.webp") + INDEX_RESERVE
    );
  }

  it("keeps two images in one part when they fit with the reserve for the index exactly", async () => {
    state.partBytes = boundary();
    const { parts, sink } = sinkOf();

    const result = await buildImageParts({
      bucket: bucketOf(),
      generatedAt,
      images: images(2),
      sink,
    });

    expect(result).toEqual({ omitted: 0, parts: 1 });
    expect(parts.map((part) => part.ordinal)).toEqual([2]);
  });

  it("starts a second part when the next image is one byte over what fits with the reserve", async () => {
    state.partBytes = boundary() - 1;
    const { parts, sink } = sinkOf();

    const result = await buildImageParts({
      bucket: bucketOf(),
      generatedAt,
      images: images(2),
      sink,
    });

    expect(result).toEqual({ omitted: 0, parts: 2 });
    expect(parts.map((part) => part.ordinal)).toEqual([2, 3]);
  });

  it("lists what could not be read only in the index of the last part", async () => {
    state.partBytes = boundary() - 1;
    const { parts, sink } = sinkOf();

    const result = await buildImageParts({
      bucket: bucketOf(["media/asset2.webp"]),
      generatedAt,
      images: images(3),
      sink,
    });

    expect(result).toEqual({ omitted: 1, parts: 2 });
    const first = decoder.decode(parts[0]?.bytes);
    const last = decoder.decode(parts[1]?.bytes);
    expect(first).not.toContain('"omitted"');
    expect(last).toContain('"omitted"');
    expect(last).toContain("asset2");
  });
});
