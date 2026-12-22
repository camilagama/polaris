import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countOutboxCommands } from "./indexeddb-storage";
import { anyOutboxOnDisk } from "./outbox-on-disk";

vi.mock("./indexeddb-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./indexeddb-storage")>()),
  countOutboxCommands: vi.fn(),
}));

const databases = vi.fn<() => Promise<{ name?: string | undefined }[]>>();
const countCommands = vi.mocked(countOutboxCommands);

describe("anyOutboxOnDisk: a queue of one command", () => {
  beforeEach(() => {
    vi.stubGlobal("indexedDB", { databases });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    databases.mockReset();
    countCommands.mockReset();
  });

  it("counts a single command as a queue", async () => {
    databases.mockResolvedValue([{ name: "polaris-outbox-a" }]);
    countCommands.mockResolvedValue(1);

    await expect(anyOutboxOnDisk()).resolves.toBe(true);
  });

  it("is found even when it is the last database after empty ones", async () => {
    databases.mockResolvedValue([
      { name: "polaris-outbox-a" },
      { name: "polaris-outbox-b" },
    ]);
    countCommands.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    await expect(anyOutboxOnDisk()).resolves.toBe(true);
  });
});
