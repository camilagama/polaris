import type { EntryArtImage } from "@polaris/db/admin-entry-art-repository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type AdminDependencies, createAdminApp } from "./app";
import { sanitizeJpeg } from "./entry-art-jpeg";
import type { EntryArtStore } from "./entry-art-routes";
import {
  largeJpeg,
  MemoryBucket,
  quantizedBy,
  smallJpeg,
} from "./entry-art-test-support";

const ORIGIN = "https://admin.example.invalid";
const NOW = Date.UTC(2026, 11, 22, 15);
const ID = "0199a0a0-0000-7000-8000-000000000001";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return () => {
    vi.useRealTimers();
  };
});

const files = (step: number) => ({
  large: largeJpeg({ ...quantizedBy(step), scan: [1] }),
  small: smallJpeg({ ...quantizedBy(step), scan: [1] }),
});

/** A set that already holds the picture of step 1 under `ID`. */
async function setup() {
  const sent = files(1);
  const stored = async (bytes: Uint8Array, size: "large" | "small") => ({
    bytes: bytes.length,
    height: 1,
    key: size,
    sha256: (await sanitizeJpeg(bytes, size)).sha256,
    width: 1,
  });
  const image: EntryArtImage = {
    createdAt: new Date(NOW).toISOString(),
    focus: "top",
    id: ID,
    large: await stored(sent.large, "large"),
    position: 0,
    small: await stored(sent.small, "small"),
  };
  const store = {
    list: () =>
      Promise.resolve({ images: [image], pendingCleanup: [], version: 1 }),
  } as unknown as EntryArtStore;
  const app = createAdminApp({
    authenticate: () => Promise.resolve({ subject: "subject-1" }),
    entryArt: {
      run: (
        _bindings: unknown,
        operation: (database: EntryArtStore) => unknown
      ) => operation(store),
    },
    report: vi.fn(),
    resolvePrincipal: () => Promise.resolve({ id: ID, role: "platform_owner" }),
  } as unknown as AdminDependencies);
  const bucket = new MemoryBucket(() => NOW);
  return async (upload: ReturnType<typeof files>) => {
    const form = new FormData();
    form.set("focus", "top");
    form.set("large", new Blob([upload.large]), "large.jpg");
    form.set("small", new Blob([upload.small]), "small.jpg");
    const response = await app.fetch(
      new Request(`${ORIGIN}/api/entry-art`, {
        body: form,
        headers: {
          "cf-access-jwt-assertion": "token",
          origin: ORIGIN,
          "x-entry-art-id": ID,
        },
        method: "POST",
      }),
      {
        ACCESS_AUDIENCE: "a".repeat(64),
        ACCESS_TEAM_DOMAIN: "polaris.cloudflareaccess.com",
        ADMIN_HYPERDRIVE: { connectionString: "postgresql://unused" },
        PLATFORM_ASSETS: bucket,
      }
    );
    return { body: await response.json(), status: response.status };
  };
}

describe("the same id sent again", () => {
  it("is accepted when both files are the same", async () => {
    const send = await setup();
    expect(await send(files(1))).toEqual({
      body: { id: ID, published: true, version: 1 },
      status: 201,
    });
  });

  it.each(["large", "small"] as const)(
    "is a conflict when only the %s file is another, never a success",
    async (size) => {
      const send = await setup();
      expect(await send({ ...files(1), [size]: files(2)[size] })).toEqual({
        body: { error: "entry_art_conflict" },
        status: 409,
      });
    }
  );
});
