import type { EntryArtImage } from "@polaris/db/admin-entry-art-repository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type AdminDependencies, createAdminApp } from "./app";
import { MAX_ENTRY_ART } from "./entry-art-manifest";
import type { EntryArtStore } from "./entry-art-routes";
import { MemoryBucket } from "./entry-art-test-support";

// The domain has one role, which holds everything; a role that reads without `platform_content:manage` is one only
// this test knows, so the list reaches its own guard before taking a picture out.
vi.mock("@polaris/domain/admin/platform-capabilities", async (importActual) => {
  const actual =
    await importActual<
      typeof import("@polaris/domain/admin/platform-capabilities")
    >();
  return {
    ...actual,
    hasPlatformCapability: (role: string, capability: string) =>
      role === "content_reader"
        ? capability === "platform:read"
        : actual.hasPlatformCapability(role, capability),
  };
});

const ORIGIN = "https://admin.example.invalid";
const NOW = Date.UTC(2026, 11, 22, 15);
const uuid = (n: number) =>
  `0199a0a0-0000-7000-8000-${String(n).padStart(12, "0")}`;

const file = (key: string) => ({
  bytes: 1,
  height: 1,
  key,
  sha256: "0".repeat(64),
  width: 1,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  return () => {
    vi.useRealTimers();
  };
});

/** One picture over the limit, all old enough to count as left by a send that died. */
function setup(role: string) {
  let images: EntryArtImage[] = Array.from(
    { length: MAX_ENTRY_ART + 1 },
    (_, position) => ({
      createdAt: new Date(NOW - 61_000 + position).toISOString(),
      focus: "center",
      id: uuid(position + 1),
      large: file(`large-${position}`),
      position,
      small: file(`small-${position}`),
    })
  );
  const remove = vi.fn((_principal: string, id: string) => {
    images = images.filter((image) => image.id !== id);
    return Promise.resolve(2);
  });
  const store = {
    list: () => Promise.resolve({ images, pendingCleanup: [], version: 1 }),
    remove,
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
    resolvePrincipal: () => Promise.resolve({ id: uuid(10), role }),
  } as unknown as AdminDependencies);
  const list = async () => {
    const response = await app.fetch(
      new Request(`${ORIGIN}/api/entry-art`, {
        headers: { "cf-access-jwt-assertion": "token" },
      }),
      {
        ACCESS_AUDIENCE: "a".repeat(64),
        ACCESS_TEAM_DOMAIN: "polaris.cloudflareaccess.com",
        ADMIN_HYPERDRIVE: { connectionString: "postgresql://unused" },
        PLATFORM_ASSETS: new MemoryBucket(() => NOW),
      }
    );
    const body = (await response.json()) as { images: { id: string }[] };
    return {
      ids: body.images.map(({ id }) => id),
      status: response.status,
    };
  };
  return { list, remove };
}

describe("the list of a set over the limit", () => {
  it("takes no picture out when the reader may not manage them", async () => {
    const { list, remove } = setup("content_reader");

    expect(await list()).toEqual({
      ids: [1, 2, 3, 4].map(uuid),
      status: 200,
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("takes the newest picture out when the reader may manage them", async () => {
    const { list, remove } = setup("platform_owner");

    expect(await list()).toEqual({ ids: [1, 2, 3].map(uuid), status: 200 });
    expect(remove).toHaveBeenCalledExactlyOnceWith(uuid(10), uuid(4), 1);
  });
});
