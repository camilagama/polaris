import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countOutboxCommands } from "./indexeddb-storage";
import { anyOutboxOnDisk } from "./outbox-on-disk";

vi.mock("./indexeddb-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./indexeddb-storage")>()),
  countOutboxCommands: vi.fn(),
}));

const databases = vi.fn<() => Promise<{ name?: string | undefined }[]>>();
const countCommands = vi.mocked(countOutboxCommands);

describe("anyOutboxOnDisk", () => {
  beforeEach(() => {
    vi.stubGlobal("indexedDB", { databases });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    databases.mockReset();
    countCommands.mockReset();
  });

  it("não há fila quando o navegador não tem nenhuma base", async () => {
    databases.mockResolvedValue([]);

    await expect(anyOutboxOnDisk()).resolves.toBe(false);
    expect(countCommands).not.toHaveBeenCalled();
  });

  it("só conta bases do outbox e trata nome ausente como vazio", async () => {
    databases.mockResolvedValue([
      { name: "polaris-thumbs-x" },
      { name: "x-polaris-outbox-y" },
      { name: undefined },
      { name: "polaris-outbox-a" },
    ]);
    countCommands.mockResolvedValue(0);

    await expect(anyOutboxOnDisk()).resolves.toBe(false);
    expect(countCommands.mock.calls).toEqual([["polaris-outbox-a"]]);
  });

  it("para na primeira base com comando, sem contar as seguintes", async () => {
    databases.mockResolvedValue([
      { name: "polaris-outbox-a" },
      { name: "polaris-outbox-b" },
      { name: "polaris-outbox-c" },
    ]);
    countCommands
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5);

    await expect(anyOutboxOnDisk()).resolves.toBe(true);
    expect(countCommands.mock.calls).toEqual([
      ["polaris-outbox-a"],
      ["polaris-outbox-b"],
    ]);
  });
});
