// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importTemplateCsv } from "./import-model";
import { useProductImport } from "./use-product-import";

const organizationState = { role: "owner" };
const readPlan = vi.fn();
const namesExisting = vi.fn();
const pause = vi.fn<(ms: number) => Promise<void>>();

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: {
      role: organizationState.role,
      timezone: "America/Sao_Paulo",
    },
    organizationId: "org-a",
  }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: { signal: AbortSignal }) =>
        readPlan(input, options),
    },
    product: {
      namesExisting: (input: unknown) => namesExisting(input),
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

const freePlan = {
  accessEndsAt: null,
  limits: { goals: 1, images: 50, variants: 50 },
  nextCharge: null,
  state: "free",
  usage: { goals: 0, images: 0, variants: 47 },
};

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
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
  organizationState.role = "owner";
  readPlan.mockReset();
  readPlan.mockResolvedValue(freePlan);
  namesExisting.mockReset();
  namesExisting.mockResolvedValue({ names: [] });
  pause.mockReset();
  pause.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("useProductImport: a leitura do plano tenta de novo", () => {
  it("a 1ª leitura do plano falha de forma passageira e a 2ª responde: a prévia mostra o limite do plano", async () => {
    readPlan.mockRejectedValueOnce(noAnswer()).mockResolvedValueOnce(freePlan);
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).toHaveBeenCalledTimes(2);
    expect(readPlan.mock.calls[0]?.[0]).toEqual({ organizationId: "org-a" });
    expect(readPlan.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);
    expect(stateOf(view).limitHelp).toEqual({
      action: "upgrade",
      usage: { max: 50, subject: "variants", used: 47 },
    });
  });

  it("três falhas passageiras: exatamente três chamadas e a prévia abre sem o plano e sem problema", async () => {
    readPlan.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).toHaveBeenCalledTimes(3);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(stateOf(view).fileProblem).toBeNull();
    expect(stateOf(view).plan?.toSend).toHaveLength(1);
    expect(stateOf(view).limitHelp?.usage ?? null).toBeNull();
  });

  it("uma recusa definitiva é uma chamada só e a prévia abre sem o plano", async () => {
    readPlan.mockRejectedValue(refused());
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();
    expect(stateOf(view).fileProblem).toBeNull();
    expect(stateOf(view).limitHelp?.usage ?? null).toBeNull();
  });

  it("escolher outro arquivo durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    readPlan.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    act(() => actionsOf(view).chooseFile(csvFile("outro.csv")));
    wait.resolve();
    await settle();
    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(stateOf(view)).toMatchObject({ plan: null, reading: false });
  });

  it("recomeçar (fechar o diálogo) durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    readPlan.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    act(() => actionsOf(view).reset());
    wait.resolve();
    await settle();
    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(stateOf(view)).toMatchObject({ file: null, reading: false });
  });

  it("sair da página durante a espera: a leitura antiga não chama de novo", async () => {
    const wait = deferred();
    pause.mockReturnValue(wait.promise);
    readPlan.mockRejectedValue(noAnswer());
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    view.unmount();
    wait.resolve();
    await settle();
    expect(readPlan).toHaveBeenCalledTimes(1);
  });

  it("quem não pode ver a cobrança não lê o plano", async () => {
    organizationState.role = "seller";
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).not.toHaveBeenCalled();
  });

  it("as duas leituras saem juntas: com os nomes sem resposta o plano já foi pedido", async () => {
    const names = deferred();
    namesExisting.mockReturnValue(names.promise.then(() => ({ names: [] })));
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    expect(readPlan).toHaveBeenCalledTimes(1);
    names.resolve();
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
  });

  describe("os nomes falham de vez", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("o plano entre tentativas não chama de novo e ler o arquivo outra vez lê os dois", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
      pause.mockImplementation(
        (ms) =>
          new Promise<void>((done) => {
            setTimeout(done, ms);
          })
      );
      let failNames: () => void = () => undefined;
      namesExisting.mockReturnValueOnce(
        new Promise((_, reject) => {
          failNames = () => reject(refused());
        })
      );
      readPlan.mockRejectedValue(noAnswer());
      const view = mount();
      await readChosen(view);
      await vi.advanceTimersByTimeAsync(0);
      expect(readPlan).toHaveBeenCalledTimes(1);
      expect(pause).toHaveBeenCalledTimes(1);
      await act(async () => {
        failNames();
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(stateOf(view).fileProblem).toEqual(expect.any(String));
      expect(stateOf(view)).toMatchObject({ plan: null, reading: false });
      const problem = stateOf(view).fileProblem;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(readPlan).toHaveBeenCalledTimes(1);
      expect(pause).toHaveBeenCalledTimes(1);
      expect(stateOf(view).fileProblem).toBe(problem);

      namesExisting.mockResolvedValue({ names: [] });
      readPlan.mockResolvedValue(freePlan);
      await act(async () => {
        actionsOf(view).readFile();
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(namesExisting).toHaveBeenCalledTimes(2);
      expect(readPlan).toHaveBeenCalledTimes(2);
      expect(stateOf(view).step).toEqual({ kind: "preview" });
    });
  });
});
