// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCustomerImport } from "./use-customer-import";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
}));
const device = vi.hoisted(() => ({
  localRows: [] as unknown[],
  runtime: null as { syncNow: () => Promise<void> } | null,
  workspace: false,
}));

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: api.create,
      findPossibleDuplicates: api.findPossibleDuplicates,
      list: api.list,
    },
  },
}));
vi.mock("../../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.runtime,
}));
vi.mock("../../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () =>
    device.workspace
      ? {
          stores: {
            writer: { rows: () => Promise.resolve(device.localRows) },
          },
        }
      : null,
}));
vi.mock("../../catalog/product-import-send", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../catalog/product-import-send")
  >()),
  IMPORT_CALL_INTERVAL_MS: 0,
}));

const CSV = "Nome;Telefone\nAna;11911111111\nBia;11922222222";

function localRow(phone: string, archivedAt: string | null) {
  return {
    archivedAt,
    email: null,
    id: `id-${phone}`,
    name: "Local",
    notes: null,
    phone,
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
  };
}

async function toPreview(text: string, onEntered = vi.fn()) {
  const hook = renderHook(() => useCustomerImport({ onEntered, online: true }));
  act(() => {
    hook.result.current[1].chooseFile(new File([text], "clientes.csv"));
  });
  act(() => {
    hook.result.current[1].readFile();
  });
  await waitFor(() => expect(hook.result.current[0].plan).not.toBeNull());
  return { hook, onEntered };
}

beforeEach(() => {
  device.localRows = [];
  device.runtime = null;
  device.workspace = false;
  api.create.mockReset();
  api.create.mockResolvedValue({});
  api.findPossibleDuplicates.mockReset();
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
});

afterEach(() => {
  cleanup();
});

describe("reading the file in the customer import", () => {
  it("does not read the store's customers for a file with no row below the header", async () => {
    const { hook } = await toPreview("Nome;Telefone\n");
    expect(hook.result.current[0].plan?.total).toBe(0);
    expect(api.list).not.toHaveBeenCalled();
  });

  it("reads the store's customers when the file has rows", async () => {
    await toPreview(CSV);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("tells a customer of the device copy as archived only when it has an archived date", async () => {
    device.workspace = true;
    device.localRows = [
      localRow("11911111111", "2026-10-01T12:00:00.000Z"),
      localRow("11922222222", null),
    ];
    const { hook } = await toPreview(CSV);
    expect(
      hook.result.current[0].plan?.existing.map((row) => [
        row.profile.name,
        row.archived,
      ])
    ).toEqual([
      ["Ana", true],
      ["Bia", false],
    ]);
  });
});

describe("running the customer import", () => {
  it("syncs the device once and tells the screen when the run ends", async () => {
    const syncNow = vi.fn(() => Promise.resolve());
    device.runtime = { syncNow };
    const { hook, onEntered } = await toPreview(CSV);
    act(() => {
      hook.result.current[1].confirm();
    });
    await waitFor(() =>
      expect(hook.result.current[0].step.kind).toBe("result")
    );
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it("goes on by itself twice when a run stops with no answer, then pauses", async () => {
    api.create.mockRejectedValue(new Error("customer_not_confirmed"));
    const { hook } = await toPreview("Nome;Telefone\nAna;11911111111");
    act(() => {
      hook.result.current[1].confirm();
    });
    await waitFor(() =>
      expect(hook.result.current[0].step.kind).toBe("paused")
    );
    expect(hook.result.current[0].step).toEqual({
      kind: "paused",
      pause: { kind: "interrupted" },
    });
    expect(api.create).toHaveBeenCalledTimes(9);
  });
});
