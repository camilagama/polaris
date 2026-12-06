import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { unzip } from "./ci-timing.mjs";

const LOCAL_SIGNATURE = 0x04_03_4b_50;
const CENTRAL_SIGNATURE = 0x02_01_4b_50;
const END_SIGNATURE = 0x06_05_4b_50;

/**
 * A zip as GitHub serves an artifact: each entry may carry an extra field in its local header and another, of a
 * different size, in the central directory, and a comment in the central directory; the archive may end with a comment.
 */
function zipOf(entries, { archiveComment = Buffer.alloc(0) } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const {
    name,
    data = Buffer.alloc(0),
    deflate = false,
    localExtra = Buffer.alloc(0),
    centralExtra = Buffer.alloc(0),
    comment = Buffer.alloc(0),
  } of entries) {
    const nameBuffer = Buffer.from(name);
    const body = deflate ? deflateRawSync(data) : data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(localExtra.length, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(centralExtra.length, 30);
    central.writeUInt16LE(comment.length, 32);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuffer, localExtra, body);
    centrals.push(central, nameBuffer, centralExtra, comment);
    offset += 30 + nameBuffer.length + localExtra.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END_SIGNATURE, 0);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(archiveComment.length, 20);
  return Buffer.concat([...locals, directory, end, archiveComment]);
}

const names = (files) => files.map((file) => file.name);

describe("unzip: an archive with nothing in it", () => {
  it("is a list with no file, not a zip that cannot be read", () => {
    expect(unzip(zipOf([]))).toEqual([]);
  });

  it("refuses 22 bytes that are not an end record", () => {
    expect(() => unzip(Buffer.alloc(22))).toThrow("not a zip file");
  });
});

describe("unzip: folders", () => {
  it("lists the files and leaves out the entry of a folder", () => {
    const zip = zipOf([
      { name: "pasta/" },
      { data: Buffer.from("um"), name: "pasta/a.json" },
      { name: "pasta/fundo/" },
      { data: Buffer.from("dois"), name: "pasta/fundo/b.json" },
    ]);

    const files = unzip(zip);

    expect(names(files)).toEqual(["pasta/a.json", "pasta/fundo/b.json"]);
    expect(files[1].data.toString()).toBe("dois");
  });
});

describe("unzip: the fields that vary in size", () => {
  const extra = Buffer.from([0x55, 0x54, 0x05, 0x00, 1, 2, 3, 4, 5]);

  it("reads the entry after one whose central record has an extra field and a comment", () => {
    const zip = zipOf([
      {
        centralExtra: extra,
        comment: Buffer.from("nota do arquivo"),
        data: Buffer.from("primeiro"),
        name: "a.json",
      },
      { data: Buffer.from("segundo"), name: "b.json" },
      { data: Buffer.from("terceiro"), name: "c.json" },
    ]);

    const files = unzip(zip);

    expect(names(files)).toEqual(["a.json", "b.json", "c.json"]);
    expect(files.map((file) => file.data.toString())).toEqual([
      "primeiro",
      "segundo",
      "terceiro",
    ]);
  });

  it("starts the data after the extra field of the local header, which is not the one of the central record", () => {
    const zip = zipOf([
      {
        centralExtra: Buffer.alloc(2),
        data: Buffer.from("conteudo guardado"),
        localExtra: extra,
        name: "a.json",
      },
      {
        centralExtra: Buffer.alloc(0),
        data: Buffer.from("comprimido ".repeat(30)),
        deflate: true,
        localExtra: Buffer.alloc(20),
        name: "b.json",
      },
    ]);

    const files = unzip(zip);

    expect(files[0].data.toString()).toBe("conteudo guardado");
    expect(files[1].data.toString()).toBe("comprimido ".repeat(30));
  });

  it("finds the end record before a comment of the archive", () => {
    const zip = zipOf([{ data: Buffer.from("x"), name: "a.json" }], {
      archiveComment: Buffer.from("zip montado pelo GitHub"),
    });

    expect(names(unzip(zip))).toEqual(["a.json"]);
  });
});
