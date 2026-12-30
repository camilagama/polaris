// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCustomerImport } from "./use-customer-import";

const api = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn() }));
const device = vi.hoisted(() => ({ rows: vi.fn() }));

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: { customer: { create: api.create, list: api.list } },
}));
vi.mock("../../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({ stores: { writer: { rows: device.rows } } }),
}));

const CSV = "Nome;Telefone\nAna;11911111111";
const DEVICE_TEXT =
  "Não foi possível carregar os clientes do aparelho. Tente novamente.";
const CONNECTION_TEXT =
  "Não foi possível carregar os clientes da loja: a conexão falhou. Tente novamente.";
const SERVER_TEXT =
  "Não foi possível carregar os clientes da loja. Tente novamente.";

/** Rejects only after the other reads of the same turn had their say. */
function later(failure: Error) {
  return () =>
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(failure), 0);
    });
}

async function readFile() {
  const hook = renderHook(() =>
    useCustomerImport({ onEntered: vi.fn(), online: true })
  );
  act(() => {
    hook.result.current[1].chooseFile(new File([CSV], "clientes.csv"));
  });
  act(() => {
    hook.result.current[1].readFile();
  });
  await waitFor(() =>
    expect(hook.result.current[0].fileProblem).not.toBeNull()
  );
  return hook.result.current[0];
}

function expectNoPreview(state: Awaited<ReturnType<typeof readFile>>) {
  expect(state.step).toEqual({ kind: "file" });
  expect(state.plan).toBeNull();
  expect(state.reading).toBe(false);
}

beforeEach(() => {
  api.create.mockReset();
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
  device.rows.mockReset();
  device.rows.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
});

describe("a importação de clientes quando uma leitura falha", () => {
  it.each([
    ["TypeError", new TypeError("Failed to fetch")],
    ["erro comum", new Error("banco local fechado")],
  ])(
    "com %s na cópia do aparelho, não diz que a conexão falhou nem abre a prévia",
    async (_name, failure) => {
      device.rows.mockRejectedValue(failure);

      const state = await readFile();

      expect(state.fileProblem).toBe(DEVICE_TEXT);
      expectNoPreview(state);
    }
  );

  it("com a cópia do aparelho que lança na hora, diz o mesmo", async () => {
    device.rows.mockImplementation(() => {
      throw new TypeError("database closed");
    });

    const state = await readFile();

    expect(state.fileProblem).toBe(DEVICE_TEXT);
    expectNoPreview(state);
  });

  it("com TypeError no servidor, segue dizendo que a conexão falhou", async () => {
    api.list.mockRejectedValue(new TypeError("Failed to fetch"));

    const state = await readFile();

    expect(state.fileProblem).toBe(CONNECTION_TEXT);
    expectNoPreview(state);
  });

  it("com as duas falhas, a do aparelho antes, vale a do servidor (conexão)", async () => {
    device.rows.mockRejectedValue(new Error("banco local fechado"));
    api.list.mockImplementation(later(new TypeError("Failed to fetch")));

    const state = await readFile();

    expect(state.fileProblem).toBe(CONNECTION_TEXT);
    expectNoPreview(state);
  });

  it("com as duas falhas, a do aparelho antes, vale a do servidor (erro comum)", async () => {
    device.rows.mockRejectedValue(new TypeError("database closed"));
    api.list.mockImplementation(later(new Error("boom")));

    const state = await readFile();

    expect(state.fileProblem).toBe(SERVER_TEXT);
    expectNoPreview(state);
  });

  it("com as duas falhas, a do servidor antes, vale a do servidor", async () => {
    device.rows.mockImplementation(later(new Error("banco local fechado")));
    api.list.mockRejectedValue(new TypeError("Failed to fetch"));

    const state = await readFile();

    expect(state.fileProblem).toBe(CONNECTION_TEXT);
    expectNoPreview(state);
  });
});
