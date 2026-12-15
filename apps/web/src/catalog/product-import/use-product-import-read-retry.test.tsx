// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importTemplateCsv } from "./import-model";
import { useProductImport } from "./use-product-import";

const namesExisting = vi.fn();
const pause = vi.fn<(ms: number) => Promise<void>>();

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: false,
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.resolve(null) },
    product: {
      namesExisting: (input: unknown, options: { signal: AbortSignal }) =>
        namesExisting(input, options),
    },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/read-with-retry", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../lib/read-with-retry")>();
  return {
    ...original,
    readWithRetry: (
      read: Parameters<typeof original.readWithRetry>[0],
      options: Parameters<typeof original.readWithRetry>[1]
    ) =>
      original.readWithRetry(read, {
        ...options,
        isOnline: () => true,
        mayRetry: () => true,
        wait: (ms) => pause(ms),
      }),
  };
});

const noAnswer = () => new TypeError("Failed to fetch");
const refused = () =>
  Object.assign(new Error("proibido"), { code: "FORBIDDEN", status: 403 });

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function hangUntilAborted(_input: unknown, options: { signal: AbortSignal }) {
  return new Promise<never>((_, reject) => {
    options.signal.addEventListener("abort", () =>
      reject(options.signal.reason)
    );
  });
}

function csvFile(name = "produtos.csv"): File {
  return new File([`${importTemplateCsv()}Camiseta\n`], name, {
    type: "text/csv",
  });
}

function mount() {
  return renderHook(() =>
    useProductImport({ categories: [], onEntered: vi.fn(), online: true })
  );
}

type Mounted = ReturnType<typeof mount>;
const stateOf = (view: Mounted) => view.result.current[0];
const actionsOf = (view: Mounted) => view.result.current[1];

async function readChosen(view: Mounted, file: File = csvFile()) {
  act(() => actionsOf(view).chooseFile(file));
  await act(async () => {
    actionsOf(view).readFile();
    await Promise.resolve();
  });
}

async function settle() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

beforeEach(() => {
  namesExisting.mockReset();
  namesExisting.mockResolvedValue({ names: [] });
  pause.mockReset();
  pause.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("useProductImport: a conferência dos nomes tenta de novo", () => {
  it("a 1ª conferência falha de forma passageira e a 2ª responde: a prévia aparece sem problema", async () => {
    namesExisting
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce({ names: [] });
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(stateOf(view).fileProblem).toBeNull();
    expect(stateOf(view).plan?.toSend).toHaveLength(1);
    expect(namesExisting).toHaveBeenCalledTimes(2);
  });

  it("três falhas passageiras: o problema de hoje no passo do arquivo, depois de exatamente três chamadas", async () => {
    namesExisting.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(stateOf(view).fileProblem).not.toBeNull());
    expect(stateOf(view).fileProblem).toContain("os produtos da loja");
    expect(stateOf(view).step).toEqual({ kind: "file" });
    expect(stateOf(view).reading).toBe(false);
    expect(namesExisting).toHaveBeenCalledTimes(3);
  });

  it("uma recusa definitiva é uma chamada só", async () => {
    namesExisting.mockRejectedValue(refused());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(stateOf(view).fileProblem).not.toBeNull());
    expect(stateOf(view).step).toEqual({ kind: "file" });
    expect(namesExisting).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
  });

  it("a leitura segue em andamento durante as tentativas", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    namesExisting
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce({ names: [] });
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    expect(stateOf(view).reading).toBe(true);
    expect(stateOf(view).step).toEqual({ kind: "file" });
    await act(async () => {
      wait.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(stateOf(view).reading).toBe(false);
  });

  it("escolher outro arquivo durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    namesExisting.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    act(() => actionsOf(view).chooseFile(csvFile("outro.csv")));
    wait.resolve();
    await settle();
    expect(namesExisting).toHaveBeenCalledTimes(1);
    expect(stateOf(view)).toMatchObject({ plan: null, reading: false });
    expect(stateOf(view).fileProblem).toBeNull();
  });

  it("recomeçar (fechar o diálogo) durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    namesExisting.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    act(() => actionsOf(view).reset());
    wait.resolve();
    await settle();
    expect(namesExisting).toHaveBeenCalledTimes(1);
    expect(stateOf(view)).toMatchObject({ file: null, reading: false });
  });

  it("sair da página com a conferência no ar aborta o sinal dela", async () => {
    namesExisting.mockReturnValue(new Promise(() => undefined));
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    const signal = namesExisting.mock.calls[0]?.[1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    view.unmount();
    await waitFor(() => expect(signal.aborted).toBe(true), { timeout: 2000 });
    expect(namesExisting).toHaveBeenCalledTimes(1);
  });

  it("escolher outro arquivo com a conferência no ar cancela o sinal dela, sem nova tentativa nem problema", async () => {
    namesExisting.mockImplementation(hangUntilAborted);
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    const signal = namesExisting.mock.calls[0]?.[1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    act(() => actionsOf(view).chooseFile(csvFile("outro.csv")));
    await waitFor(() => expect(signal.aborted).toBe(true), { timeout: 2000 });
    expect(signal.reason).toMatchObject({ name: "AbortError" });
    await settle();
    expect(namesExisting).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
    expect(stateOf(view)).toMatchObject({ plan: null, reading: false });
    expect(stateOf(view).fileProblem).toBeNull();
    expect(stateOf(view).step).toEqual({ kind: "file" });
  });

  it("recomeçar (fechar o diálogo) com a conferência no ar cancela o sinal dela e volta ao início", async () => {
    namesExisting.mockImplementation(hangUntilAborted);
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    const signal = namesExisting.mock.calls[0]?.[1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    act(() => actionsOf(view).reset());
    await waitFor(() => expect(signal.aborted).toBe(true), { timeout: 2000 });
    expect(signal.reason).toMatchObject({ name: "AbortError" });
    await settle();
    expect(namesExisting).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
    expect(stateOf(view)).toMatchObject({
      file: null,
      fileProblem: null,
      plan: null,
      reading: false,
    });
    expect(stateOf(view).step).toEqual({ kind: "file" });
  });

  it("sair da página durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    namesExisting.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    view.unmount();
    wait.resolve();
    await settle();
    expect(namesExisting).toHaveBeenCalledTimes(1);
  });
});
