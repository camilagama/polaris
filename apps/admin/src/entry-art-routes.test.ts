import {
  EntryArtRefusedError,
  type EntryArtImage,
  type NewEntryArt,
} from "@polaris/db/admin-entry-art-repository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseEntryArtManifest } from "../../web/src/server/routes/entry-art";
import {
  type AdminBindings,
  type AdminDependencies,
  createAdminApp,
} from "./app";
import { MAX_JPEG_BYTES } from "./entry-art-jpeg";
import { MANIFEST_KEY } from "./entry-art-manifest";
import type { EntryArtDependencies, EntryArtStore } from "./entry-art-routes";
import {
  largeJpeg,
  MemoryBucket,
  quantizedBy,
  segment,
  smallJpeg,
  text,
} from "./entry-art-test-support";

/**
 * The routes of the entry screen's pictures through the whole app (ADR 0108, ADR 0070 amended), over a store in memory
 * that answers as the functions of migration 0141 do: the version, the ceiling of five, the replay and the refusals.
 * The same flows run against PostgreSQL in entry-art.workerd-db.test.ts.
 */

const ORIGIN = "https://admin.example.invalid";
const NOW = Date.UTC(2026, 11, 22, 15);
const PRINCIPAL = "0199a0a0-0000-7000-8000-00000000000a";
const uuid = (n: number) =>
  `0199a0a0-0000-7000-8000-${String(n).padStart(12, "0")}`;
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
];

type Removed = NewEntryArt & { cleaned: boolean };

class MemoryStore implements EntryArtStore {
  active: Omit<EntryArtImage, "position">[] = [];
  removed: Removed[] = [];
  version = 0;

  add = async (_principal: string, picture: NewEntryArt) => {
    await Promise.resolve();
    const { id } = picture;
    const same = (other: NewEntryArt) =>
      other.large.sha256 === picture.large.sha256 &&
      other.small.sha256 === picture.small.sha256;
    const position = this.active.findIndex((image) => image.id === id);
    const known =
      this.active[position] ?? this.removed.find((image) => image.id === id);
    if (known) {
      if (!same(known)) {
        throw new EntryArtRefusedError("entry_art_conflict");
      }
      return {
        position: position === -1 ? null : position,
        replay: true,
        version: this.version,
      };
    }
    if (this.active.length >= 5) {
      throw new EntryArtRefusedError("entry_art_limit");
    }
    this.active.push({
      ...picture,
      createdAt: new Date(Date.now() + this.version).toISOString(),
    });
    this.version += 1;
    return {
      position: this.active.length - 1,
      replay: false,
      version: this.version,
    };
  };

  list = async (_principal: string) => {
    await Promise.resolve();
    return {
      images: this.active.map((image, position) => ({ ...image, position })),
      pendingCleanup: this.removed
        .filter(({ cleaned }) => !cleaned)
        .map(({ id, large, small }) => ({
          id,
          largeKey: large.key,
          smallKey: small.key,
        })),
      version: this.version,
    };
  };

  markObjectDeleted = (_principal: string, id: string) => {
    for (const picture of this.removed) {
      picture.cleaned ||= picture.id === id;
    }
    return Promise.resolve();
  };

  remove = async (_principal: string, id: string, expected: number) => {
    await Promise.resolve();
    if (this.removed.some((image) => image.id === id)) {
      return this.version;
    }
    const target = this.active.find((image) => image.id === id);
    if (!target) {
      throw new EntryArtRefusedError("entry_art_not_found");
    }
    if (expected !== this.version) {
      throw new EntryArtRefusedError("entry_art_stale");
    }
    this.active = this.active.filter((image) => image !== target);
    this.removed.push({ ...target, cleaned: false });
    this.version += 1;
    return this.version;
  };

  reorder = async (
    _principal: string,
    ids: readonly string[],
    expected: number
  ) => {
    await Promise.resolve();
    if (expected !== this.version) {
      throw new EntryArtRefusedError("entry_art_stale");
    }
    const ordered = ids.flatMap((id) =>
      this.active.filter((image) => image.id === id)
    );
    if (
      new Set(ids).size !== ids.length ||
      ordered.length !== ids.length ||
      ids.length !== this.active.length
    ) {
      throw new EntryArtRefusedError("entry_art_invalid_order");
    }
    if (ordered.every((image, index) => image === this.active[index])) {
      return this.version;
    }
    this.active = ordered;
    this.version += 1;
    return this.version;
  };
}

let database: MemoryStore;
let bucket: MemoryBucket;
let role: string;
const report = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  database = new MemoryStore();
  bucket = new MemoryBucket(() => NOW);
  role = "platform_owner";
  report.mockReset();
  return () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  };
});

const bindings = (): AdminBindings => ({
  ACCESS_AUDIENCE: "a".repeat(64),
  ACCESS_TEAM_DOMAIN: "polaris.cloudflareaccess.com",
  ADMIN_HYPERDRIVE: { connectionString: "postgresql://unused" },
  PLATFORM_ASSETS: bucket,
});

const entryArt: EntryArtDependencies = {
  run: (_bindings, operation) => operation(database),
};

const app = createAdminApp({
  authenticate: () =>
    Promise.resolve({
      email: null,
      expiresAt: 2_000_000_000,
      issuedAt: 1_000_000_000,
      issuer: "https://polaris.cloudflareaccess.com",
      subject: "subject-1",
    }),
  entryArt,
  report,
  resolvePrincipal: () =>
    Promise.resolve({
      emailSnapshot: null,
      id: PRINCIPAL,
      issuer: "https://polaris.cloudflareaccess.com",
      role,
      subject: "subject-1",
    }),
} as unknown as AdminDependencies);

async function send(
  method: string,
  path: string,
  init: RequestInit = {},
  env: AdminBindings = bindings()
) {
  const response = await app.fetch(
    new Request(`${ORIGIN}/api${path}`, {
      ...init,
      headers: {
        "cf-access-jwt-assertion": "token",
        ...(method === "GET" ? {} : { origin: ORIGIN }),
        ...(init.headers as Record<string, string> | undefined),
      },
      method,
    }),
    env
  );
  return response;
}

const jsonOf = async (response: Response) => ({
  body: (await response.json()) as Record<string, unknown>,
  status: response.status,
});

interface Parts {
  extra?: [string, string];
  focus?: string;
  large?: Uint8Array<ArrayBuffer>;
  small?: Uint8Array<ArrayBuffer>;
}

/** The files of one picture; another step makes another picture. */
const pictureOf = (step: number) => ({
  large: largeJpeg({ ...quantizedBy(step), scan: [1] }),
  small: smallJpeg({ ...quantizedBy(step), scan: [1] }),
});

function formOf({ extra, focus = "top", ...files }: Parts) {
  const form = new FormData();
  form.set("focus", focus);
  for (const size of ["large", "small"] as const) {
    const bytes = files[size] ?? pictureOf(1)[size];
    form.set(size, new Blob([bytes], { type: "image/jpeg" }), "arquivo.jpg");
  }
  if (extra) {
    form.append(...extra);
  }
  return form;
}

const upload = (
  id: string,
  parts: Parts = {},
  headers: Record<string, string> = {}
) =>
  send("POST", "/entry-art", {
    body: formOf(parts),
    headers: { "x-entry-art-id": id, ...headers },
  });

const add = async (id: string, step = 1) =>
  jsonOf(await upload(id, pictureOf(step)));
const remove = async (id: string, version: number | string) =>
  jsonOf(await send("DELETE", `/entry-art/${id}?expectedVersion=${version}`));
const order = async (body: unknown) =>
  jsonOf(
    await send("POST", "/entry-art/order", {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    })
  );
const list = async () => jsonOf(await send("GET", "/entry-art"));
const activeIds = () => database.active.map(({ id }) => id);
const manifest = () =>
  parseEntryArtManifest(
    JSON.parse(String(bucket.objects.get(MANIFEST_KEY)?.value ?? "null"))
  );
const pictures = () =>
  [...bucket.objects.keys()].filter((key) => key !== MANIFEST_KEY).sort();
const usedKeys = () =>
  database.active.flatMap(({ large, small }) => [large.key, small.key]).sort();

describe("sending a picture", () => {
  it("stores both rebuilt files, records what the server measured and publishes the manifest", async () => {
    const metadata = segment(0xe1, [
      ...text("Exif"),
      0,
      0,
      ...text("GPS -23.5"),
    ]);
    const answer = await jsonOf(
      await upload(A, {
        large: largeJpeg({ metadata, scan: [1] }),
        small: smallJpeg({ metadata, scan: [1] }),
      })
    );
    expect(answer).toEqual({
      body: { id: A, published: true, version: 1 },
      status: 201,
    });
    const [picture] = database.active;
    expect(picture).toMatchObject({
      focus: "top",
      large: {
        bytes: largeJpeg({ scan: [1] }).length,
        height: 1500,
        width: 1200,
      },
      small: {
        bytes: smallJpeg({ scan: [1] }).length,
        height: 1000,
        width: 800,
      },
    });
    expect(bucket.objects.get(picture?.large.key ?? "")?.value).toEqual(
      largeJpeg({ scan: [1] })
    );
    expect(bucket.objects.get(picture?.small.key ?? "")?.value).toEqual(
      smallJpeg({ scan: [1] })
    );
    expect(manifest()).toMatchObject({
      images: [{ focus: "top", id: A }],
      version: 1,
    });
  });

  it("refuses the fourth with 409 before anything reaches the bucket", async () => {
    for (const [index, id] of [A, B, C].entries()) {
      // biome-ignore lint/performance/noAwaitInLoops: one after the other is the case
      expect((await add(id, index + 1)).status).toBe(201);
    }
    const put = vi.spyOn(bucket, "put");
    expect(await add(D, 4)).toEqual({
      body: { error: "entry_art_limit" },
      status: 409,
    });
    expect(put).not.toHaveBeenCalled();
    expect(activeIds()).toEqual([A, B, C]);
  });

  it.each([
    [2, [C, D]],
    [2, [C, D, E]],
    [1, [B, C, D, E]],
    [0, [A, B, C, D, E]],
  ])(
    "with %i there and simultaneous sends, exactly three stay and each of the others gets the 409",
    async (before, ids) => {
      for (const [index, id] of [A, B].slice(0, before).entries()) {
        // biome-ignore lint/performance/noAwaitInLoops: the pictures already there
        await add(id, index + 1);
      }
      const answers = await Promise.all(
        ids.map((id, index) => add(id, index + 3))
      );
      const refused = answers.filter(({ status }) => status === 409);
      expect(answers.filter(({ status }) => status === 201)).toHaveLength(
        3 - before
      );
      expect(refused).toHaveLength(ids.length - (3 - before));
      for (const { body } of refused) {
        expect(body).toEqual({ error: "entry_art_limit" });
      }
      expect(database.active).toHaveLength(3);
      for (const [index, id] of ids.entries()) {
        expect(activeIds().includes(id)).toBe(answers[index]?.status === 201);
      }
      await list();
      expect(manifest()?.images.map(({ id }) => id)).toEqual(activeIds());
      expect(pictures()).toEqual(usedKeys());
    }
  );

  it("takes its own picture out even when an order moved it off the fourth place meanwhile", async () => {
    await add(A, 1);
    await add(B, 2);
    await add(C, 3);
    const { list: read, remove: take } = database;
    // the check saw two pictures, and the order ran between the send and its compensation
    vi.spyOn(database, "list").mockImplementationOnce(async (principal) => {
      const set = await read(principal);
      return { ...set, images: set.images.slice(0, 2) };
    });
    vi.spyOn(database, "remove").mockImplementationOnce(async (...args) => {
      await database.reorder(PRINCIPAL, [D, A, B, C], database.version);
      return take(...args);
    });
    expect((await add(D, 4)).status).toBe(409);
    expect(activeIds()).toEqual([A, B, C]);
  });

  it("keeps its picture when another left before the compensation, and says the version it stands in", async () => {
    await add(A, 1);
    await add(B, 2);
    await add(C, 3);
    const { list: read, remove: take } = database;
    vi.spyOn(database, "list").mockImplementationOnce(async (principal) => {
      const set = await read(principal);
      return { ...set, images: set.images.slice(0, 2) };
    });
    vi.spyOn(database, "remove").mockImplementationOnce(async (...args) => {
      await take(PRINCIPAL, A, database.version);
      return take(...args);
    });
    expect(await add(D, 4)).toEqual({
      body: { id: D, published: true, version: database.version },
      status: 201,
    });
    expect(activeIds()).toEqual([B, C, D]);
  });

  describe("when a send dies between its record and its compensation", () => {
    beforeEach(async () => {
      await add(A, 1);
      await add(B, 2);
      const { list: read } = database;
      await add(C, 3);
      vi.spyOn(database, "list").mockImplementationOnce(async (principal) => {
        const set = await read(principal);
        return { ...set, images: set.images.slice(0, 2) };
      });
      vi.spyOn(database, "remove").mockRejectedValueOnce(
        new Error("connection lost")
      );
      expect((await add(D, 4)).status).toBe(500);
      expect(activeIds()).toEqual([A, B, C, D]);
    });

    it("its repetition takes it out, even after an order moved it to the first place", async () => {
      await order({ expectedVersion: 4, ids: [D, A, B, C] });
      expect(await add(D, 4)).toEqual({
        body: { error: "entry_art_limit" },
        status: 409,
      });
      expect(activeIds()).toEqual([A, B, C]);
    });

    it("the repetition of an accepted send does not take that picture out", async () => {
      await order({ expectedVersion: 4, ids: [D, A, B, C] });
      expect((await add(C, 3)).status).toBe(201);
      expect(activeIds()).toContain(C);
    });

    it("the next read a minute later takes it out, and never one still on its way", async () => {
      expect((await list()).body.images).toHaveLength(4);
      expect(manifest()?.images.map(({ id }) => id)).toEqual([A, B, C]);
      vi.setSystemTime(NOW + 61_000);
      const { body } = await list();
      expect(body).toMatchObject({ published: true, version: 5 });
      expect(activeIds()).toEqual([A, B, C]);
      expect(pictures()).toEqual(usedKeys());
    });

    it("the next change takes it out too, and a failure of that is left for later", async () => {
      vi.setSystemTime(NOW + 61_000);
      vi.spyOn(database, "remove").mockRejectedValueOnce(
        new Error("connection lost")
      );
      expect((await list()).status).toBe(200);
      expect(report).toHaveBeenCalledWith("entry_art_limit_not_restored", {
        errorClass: "Error",
      });
      expect(
        (await order({ expectedVersion: 4, ids: [B, A, C, D] })).status
      ).toBe(200);
      expect(activeIds()).toEqual([B, A, C]);
    });
  });

  it("answers a repeated send as the first time, without another object or version", async () => {
    await add(A);
    const before = pictures();
    expect(await add(A)).toEqual({
      body: { id: A, published: true, version: 1 },
      status: 201,
    });
    expect(pictures()).toEqual(before);
    expect(database.version).toBe(1);
  });

  it("answers two copies of one send at once with one picture and no object left over", async () => {
    const answers = await Promise.all([add(A), add(A)]);
    expect(answers.map(({ status }) => status)).toEqual([201, 201]);
    expect(activeIds()).toEqual([A]);
    expect(pictures()).toEqual(usedKeys());
  });

  it("refuses the same id with other files, and the id of a picture already removed", async () => {
    await add(A, 1);
    expect(await add(A, 2)).toEqual({
      body: { error: "entry_art_conflict" },
      status: 409,
    });
    await remove(A, 1);
    expect(await add(A, 1)).toEqual({
      body: { error: "entry_art_conflict" },
      status: 409,
    });
    expect(database.active).toEqual([]);
    expect(pictures()).toEqual([]);
  });

  it("keeps the objects when the database fails without saying whether it wrote", async () => {
    vi.spyOn(database, "add").mockRejectedValue(new Error("connection lost"));
    expect(await add(A)).toEqual({
      body: { error: "internal_error" },
      status: 500,
    });
    expect(bucket.deleted).toEqual([]);
    expect(pictures()).toHaveLength(2);
  });

  it("writes nothing in the database when the bucket refuses a file", async () => {
    const { put } = bucket;
    vi.spyOn(bucket, "put").mockImplementation((key, ...rest) =>
      key.endsWith("-small.jpg")
        ? Promise.reject(new Error("r2 down"))
        : put(key, ...rest)
    );
    expect(await add(A)).toEqual({
      body: { error: "unavailable" },
      status: 503,
    });
    expect(database.version).toBe(0);
    expect(pictures()).toEqual([]);
  });

  it("keeps the change and says it is not public yet when the manifest fails; the next read publishes it", async () => {
    const { put } = bucket;
    const failing = vi
      .spyOn(bucket, "put")
      .mockImplementation((key, ...rest) =>
        key === MANIFEST_KEY
          ? Promise.reject(new Error("r2 down"))
          : put(key, ...rest)
      );
    expect(await add(A)).toEqual({
      body: { id: A, published: false, version: 1 },
      status: 201,
    });
    expect((await list()).body).toMatchObject({ published: false, version: 1 });
    failing.mockRestore();
    expect(manifest()).toBeNull();
    expect((await list()).body).toMatchObject({ published: true, version: 1 });
    expect(manifest()?.version).toBe(1);
  });

  it("does not fail a committed change when the set cannot be read again", async () => {
    const { list: read } = database;
    vi.spyOn(database, "list")
      .mockImplementationOnce(read)
      .mockRejectedValueOnce(new Error("connection lost"));
    expect(await add(A)).toEqual({
      body: { id: A, published: false, version: 1 },
      status: 201,
    });
  });
});

describe("the body of a send", () => {
  it.each<[string, Parts, string]>([
    [
      "a progressive file",
      { large: largeJpeg({ frameMarker: 0xc2 }) },
      "not_baseline",
    ],
    [
      "a file that is not JPEG",
      { small: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) },
      "not_jpeg",
    ],
    [
      "the small file in the place of the large",
      { large: smallJpeg() },
      "bad_dimensions",
    ],
    [
      "a ratio that is not 4:5",
      { large: largeJpeg({ height: 1600 }) },
      "bad_ratio",
    ],
    ["a truncated file", { large: largeJpeg().slice(0, 900) }, "truncated"],
  ])(
    "answers 422 with the reason for %s, and stores nothing",
    async (_name, parts, reason) => {
      expect(await jsonOf(await upload(A, parts))).toEqual({
        body: { error: "entry_art_invalid_image", reason },
        status: 422,
      });
      expect(bucket.objects.size).toBe(0);
      expect(database.version).toBe(0);
    }
  );

  it("answers 413 to a Content-Length over 2 MiB without reading a byte", async () => {
    const pull = vi.fn();
    const response = await send("POST", "/entry-art", {
      body: new ReadableStream({ pull }, { highWaterMark: 0 }),
      duplex: "half",
      headers: {
        "content-length": String(2 * MAX_JPEG_BYTES + 1),
        "content-type": "multipart/form-data; boundary=x",
        "x-entry-art-id": A,
      },
    } as RequestInit);
    expect(await jsonOf(response)).toEqual({
      body: { error: "entry_art_too_large" },
      status: 413,
    });
    expect(pull).not.toHaveBeenCalled();
  });

  it.each([undefined, "10"])(
    "stops reading at 2 MiB when Content-Length is absent or lies (%s)",
    async (length) => {
      const chunk = new Uint8Array(65_536);
      let sent = 0;
      const cancel = vi.fn();
      const response = await send("POST", "/entry-art", {
        body: new ReadableStream(
          {
            cancel,
            pull(controller) {
              sent += chunk.length;
              controller.enqueue(chunk);
            },
          },
          { highWaterMark: 0 }
        ),
        duplex: "half",
        headers: {
          ...(length === undefined ? {} : { "content-length": length }),
          "content-type": "multipart/form-data; boundary=x",
          "x-entry-art-id": A,
        },
      } as RequestInit);
      expect(response.status).toBe(413);
      expect(sent).toBe(2 * MAX_JPEG_BYTES + chunk.length);
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  );

  it("answers 413 to one file over 1 MiB in a request under the ceiling", async () => {
    const large = largeJpeg({ trailing: new Array(MAX_JPEG_BYTES).fill(0) });
    expect((await upload(A, { large })).status).toBe(413);
  });

  it("answers 413 to a file that only passes 1 MiB with the header written here", async () => {
    const shell = largeJpeg({ metadata: [], scan: [1] });
    const large = largeJpeg({
      metadata: [],
      scan: new Array(MAX_JPEG_BYTES - shell.length + 1).fill(7),
    });
    expect(large.length).toBe(MAX_JPEG_BYTES);
    expect((await upload(A, { large })).status).toBe(413);
    expect(bucket.objects.size).toBe(0);
  });

  it.each<[string, () => Promise<Response>]>([
    ["no id", () => send("POST", "/entry-art", { body: formOf({}) })],
    ["an id that is a path", () => upload("../../manifest.json")],
    ["an unknown framing", () => upload(A, { focus: "middle" })],
    ["a field it does not know", () => upload(A, { extra: ["width", "1200"] })],
    ["a file sent twice", () => upload(A, { extra: ["large", "outra"] })],
    [
      "text in the place of a file",
      () => {
        const form = formOf({});
        form.set("large", "texto");
        return send("POST", "/entry-art", {
          body: form,
          headers: { "x-entry-art-id": A },
        });
      },
    ],
    [
      "a missing file",
      () => {
        const form = formOf({});
        form.delete("small");
        return send("POST", "/entry-art", {
          body: form,
          headers: { "x-entry-art-id": A },
        });
      },
    ],
    [
      "JSON",
      () =>
        send("POST", "/entry-art", {
          body: "{}",
          headers: { "content-type": "application/json", "x-entry-art-id": A },
        }),
    ],
    [
      "a multipart with no part",
      () =>
        send("POST", "/entry-art", {
          body: "nada",
          headers: {
            "content-type": "multipart/form-data; boundary=x",
            "x-entry-art-id": A,
          },
        }),
    ],
    [
      "no body",
      () =>
        send("POST", "/entry-art", {
          headers: {
            "content-type": "multipart/form-data; boundary=x",
            "x-entry-art-id": A,
          },
        }),
    ],
  ])("answers 400 to %s", async (_name, call) => {
    expect(await jsonOf(await call())).toEqual({
      body: { error: "invalid_request" },
      status: 400,
    });
    expect(bucket.objects.size).toBe(0);
  });

  it("takes the id in capitals as the same id", async () => {
    await add("0199A0A0-0000-7000-8000-00000000ABCD");
    expect(activeIds()).toEqual(["0199a0a0-0000-7000-8000-00000000abcd"]);
  });
});

describe("the list and the preview", () => {
  it("lists what the screen shows, with the limit and without a key or a digest", async () => {
    await add(A);
    const { body, status } = await list();
    expect(status).toBe(200);
    expect(body).toEqual({
      images: [
        {
          createdAt: "2026-12-22T15:00:00.000Z",
          focus: "top",
          id: A,
          large: {
            bytes: pictureOf(1).large.length,
            height: 1500,
            width: 1200,
          },
          position: 0,
          small: { bytes: pictureOf(1).small.length, height: 1000, width: 800 },
        },
      ],
      limit: 3,
      published: true,
      version: 1,
    });
  });

  it("serves the small file as an inert image nobody keeps", async () => {
    await add(A);
    const response = await send("GET", `/entry-art/${A}/image`);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      pictureOf(1).small
    );
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin"
    );
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox"
    );
    const { headers } = await send("GET", "/entry-art");
    expect(headers.get("content-security-policy")).not.toContain("sandbox");
  });

  it("answers the same 404 to an unknown, a removed and an impossible id, and to a missing object", async () => {
    await add(A, 1);
    await add(B, 2);
    await remove(A, 2);
    for (const key of usedKeys()) {
      bucket.objects.delete(key);
    }
    const answers = await Promise.all(
      [A, B, C, "manifest.json"].map(async (id) =>
        jsonOf(await send("GET", `/entry-art/${id}/image`))
      )
    );
    expect(answers).toEqual(
      new Array(4).fill({ body: { error: "not_found" }, status: 404 })
    );
  });

  it("answers 503 when the bucket fails the preview", async () => {
    await add(A);
    vi.spyOn(bucket, "get").mockRejectedValue(new Error("r2 down"));
    expect((await send("GET", `/entry-art/${A}/image`)).status).toBe(503);
  });
});

describe("ordering and removing", () => {
  beforeEach(async () => {
    await add(A, 1);
    await add(B, 2);
    await add(C, 3);
  });

  it("orders the set and publishes the new order", async () => {
    expect(
      await order({ expectedVersion: 3, ids: [C, A.toUpperCase(), B] })
    ).toEqual({
      body: { published: true, version: 4 },
      status: 200,
    });
    expect(manifest()?.images.map(({ id }) => id)).toEqual([C, A, B]);
  });

  it("refuses an old version with 409 and another set with 422", async () => {
    expect(await order({ expectedVersion: 2, ids: [C, A, B] })).toEqual({
      body: { error: "entry_art_stale" },
      status: 409,
    });
    const wrong = { body: { error: "entry_art_invalid_order" }, status: 422 };
    expect(await order({ expectedVersion: 3, ids: [A, B] })).toEqual(wrong);
    expect(await order({ expectedVersion: 3, ids: [A, A, B] })).toEqual(wrong);
    expect(activeIds()).toEqual([A, B, C]);
  });

  it.each([
    {},
    { ids: [A, B, C] },
    { expectedVersion: 3 },
    { expectedVersion: "3", ids: [A, B, C] },
    { expectedVersion: -1, ids: [A, B, C] },
    { expectedVersion: 1.5, ids: [A, B, C] },
    { expectedVersion: 3, ids: "x" },
    { expectedVersion: 3, ids: [A, "x"] },
    { expectedVersion: 3, ids: [A, 1] },
    { expectedVersion: 3, ids: new Array(21).fill(A) },
  ])("answers 400 to an order that is not one (%j)", async (body) => {
    expect(await order(body)).toEqual({
      body: { error: "invalid_request" },
      status: 400,
    });
  });

  it("removes from the database, then the manifest, then the bucket, and marks it", async () => {
    const [gone] = database.active;
    const seen: string[] = [];
    const { delete: erase, put } = bucket;
    vi.spyOn(bucket, "put").mockImplementation((...args) => {
      seen.push(`manifest of ${database.active.length}`);
      return put(...args);
    });
    vi.spyOn(bucket, "delete").mockImplementation((keys) => {
      seen.push("objects");
      return erase(keys);
    });
    expect(await remove(A, 3)).toEqual({
      body: { published: true, version: 4 },
      status: 200,
    });
    expect(seen).toEqual(["manifest of 2", "objects"]);
    expect(bucket.deleted).toEqual([gone?.large.key, gone?.small.key]);
    expect(database.removed).toMatchObject([{ cleaned: true, id: A }]);
    expect(pictures()).toEqual(usedKeys());
    expect(manifest()?.images.map(({ id }) => id)).toEqual([B, C]);
  });

  it("refuses an old version, a missing one and an unknown picture; repeating a removal is fine", async () => {
    expect(await remove(A, 2)).toEqual({
      body: { error: "entry_art_stale" },
      status: 409,
    });
    expect((await remove(A, "")).status).toBe(400);
    expect((await remove(A, "3x")).status).toBe(400);
    expect((await send("DELETE", `/entry-art/${A}`)).status).toBe(400);
    expect(await remove(D, 3)).toEqual({
      body: { error: "entry_art_not_found" },
      status: 404,
    });
    expect((await remove("x", 3)).status).toBe(404);
    expect((await remove(A, 3)).status).toBe(200);
    expect((await remove(A, 3)).status).toBe(200);
    expect(database.version).toBe(4);
  });

  it("opens the place for another picture", async () => {
    await remove(B, 3);
    expect((await add(D, 4)).status).toBe(201);
    expect(activeIds()).toEqual([A, C, D]);
  });
});

describe("who may do it, and from where", () => {
  const writes: [
    string,
    (headers: Record<string, string>) => Promise<Response>,
  ][] = [
    ["send", (headers) => upload(A, {}, headers)],
    [
      "order",
      (headers) =>
        send("POST", "/entry-art/order", {
          body: JSON.stringify({ expectedVersion: 0, ids: [] }),
          headers: { "content-type": "application/json", ...headers },
        }),
    ],
    [
      "remove",
      (headers) =>
        send("DELETE", `/entry-art/${A}?expectedVersion=0`, { headers }),
    ],
  ];

  it.each(writes)(
    "refuses to %s from another origin, before the database",
    async (_name, call) => {
      const run = vi.spyOn(entryArt, "run");
      for (const headers of [
        { origin: "https://dash.example.invalid" },
        { origin: "" },
        { "sec-fetch-site": "same-site" },
        { "sec-fetch-site": "cross-site" },
      ]) {
        // biome-ignore lint/performance/noAwaitInLoops: one origin at a time, for a readable failure
        expect((await call(headers)).status).toBe(403);
      }
      expect(run).not.toHaveBeenCalled();
      expect(database.version).toBe(0);
    }
  );

  it.each(writes)(
    "refuses to %s without platform_content:manage",
    async (_name, call) => {
      role = "somebody_else";
      expect((await call({})).status).toBe(403);
      expect(database.version).toBe(0);
      expect(bucket.objects.size).toBe(0);
    }
  );

  it("asks for platform_content:manage to write and only platform:read to read", async () => {
    const capabilities = await import(
      "@polaris/domain/admin/platform-capabilities"
    );
    const asked = vi.spyOn(capabilities, "hasPlatformCapability");
    await writes[0]?.[1]({});
    await writes[1]?.[1]({});
    await writes[2]?.[1]({});
    await list();
    await send("GET", `/entry-art/${A}/image`);
    // asked again inside each request that opens the store, to know whether it may finish a compensation
    expect(asked.mock.calls.map(([, capability]) => capability)).toEqual([
      "platform_content:manage",
      "platform_content:manage",
      "platform_content:manage",
      "platform_content:manage",
      "platform_content:manage",
      "platform_content:manage",
      "platform:read",
      "platform_content:manage",
      "platform:read",
    ]);
  });

  it("refuses the list, which updates the bucket, to another site", async () => {
    const run = vi.spyOn(entryArt, "run");
    const answers = await Promise.all(
      ["same-site", "cross-site"].map((site) =>
        send("GET", "/entry-art", { headers: { "sec-fetch-site": site } })
      )
    );
    expect(answers.map(({ status }) => status)).toEqual([403, 403]);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses to read without platform:read", async () => {
    role = "somebody_else";
    expect((await send("GET", "/entry-art")).status).toBe(403);
    expect((await send("GET", `/entry-art/${A}/image`)).status).toBe(403);
  });

  it("answers 503 to everything without the bucket, and writes nothing", async () => {
    const { PLATFORM_ASSETS: _none, ...without } = bindings();
    const init = { body: formOf({}), headers: { "x-entry-art-id": A } };
    const answers = await Promise.all([
      send("GET", "/entry-art", {}, without),
      send("GET", `/entry-art/${A}/image`, {}, without),
      send("POST", "/entry-art", init, without),
      send("DELETE", `/entry-art/${A}?expectedVersion=0`, {}, without),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([503, 503, 503, 503]);
    expect(database.version).toBe(0);
  });
});
