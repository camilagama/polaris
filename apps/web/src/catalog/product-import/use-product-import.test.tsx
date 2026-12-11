// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../../lib/unsent-work";
import { IMPORT_MAX_BYTES } from "../product-import-csv";
import { IMPORT_FILE_PROBLEM_MESSAGES } from "../product-import-rows";
import type { ImportRun, ImportStop } from "../product-import-send";
import { importTemplateCsv } from "./import-model";
import { useProductImport } from "./use-product-import";

const organizationState = {
  billingSelfService: true,
  role: "owner",
};
const namesExisting = vi.fn();
const readPlan = vi.fn();
const runImport = vi.fn();

vi.mock("../../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: organizationState.billingSelfService,
    organization: {
      role: organizationState.role,
      timezone: "America/Sao_Paulo",
    },
    organizationId: "org-a",
  }),
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    product: {
      namesExisting: (input: unknown) => namesExisting(input),
    },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (run: ImportRun, options: { signal: AbortSignal }) =>
    runImport(run, options),
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const categories: never[] = [];
const onEntered = vi.fn();

function csvFile(name = "produtos.csv"): File {
  return new File([`${importTemplateCsv()}Camiseta\n`], name, {
    type: "text/csv",
  });
}

function mount(online = true) {
  return renderHook(
    (props: { online: boolean }) =>
      useProductImport({ categories, onEntered, online: props.online }),
    { initialProps: { online } }
  );
}

type Mounted = ReturnType<typeof mount>;

const stateOf = (view: Mounted) => view.result.current[0];
const actionsOf = (view: Mounted) => view.result.current[1];

async function settle() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
}

async function startRead(view: Mounted) {
  await act(async () => {
    actionsOf(view).readFile();
    await Promise.resolve();
  });
}

async function readChosen(view: Mounted, file: File = csvFile()) {
  act(() => actionsOf(view).chooseFile(file));
  await startRead(view);
}

async function readAndConfirm(view: Mounted) {
  await readChosen(view);
  await waitFor(() => expect(stateOf(view).plan).not.toBeNull());
  act(() => actionsOf(view).confirm());
}

function runSignal(call = 0): AbortSignal {
  const options = runImport.mock.calls[call]?.[1];
  if (options === undefined) {
    throw new Error(`runImport não foi chamado na volta ${call}`);
  }
  return options.signal;
}

beforeEach(() => {
  organizationState.billingSelfService = true;
  organizationState.role = "owner";
  namesExisting.mockReset();
  namesExisting.mockResolvedValue({ names: [] });
  readPlan.mockReset();
  readPlan.mockResolvedValue(null);
  runImport.mockReset();
  runImport.mockResolvedValue({ kind: "done" } satisfies ImportStop);
  onEntered.mockReset();
});

afterEach(cleanup);

describe("useProductImport: o arquivo e a leitura", () => {
  it("ler sem arquivo não muda a leitura nem chama o servidor", async () => {
    const view = mount();
    await startRead(view);
    expect(stateOf(view).reading).toBe(false);
    expect(namesExisting).not.toHaveBeenCalled();
  });

  it("escolher outro arquivo o guarda e zera o plano e o problema da leitura anterior", async () => {
    const view = mount();
    const first = csvFile();
    act(() => actionsOf(view).chooseFile(first));
    expect(stateOf(view)).toMatchObject({
      file: first,
      step: { kind: "file" },
    });
    await startRead(view);
    await waitFor(() => expect(stateOf(view).plan).not.toBeNull());

    const other = csvFile("outro.csv");
    act(() => actionsOf(view).chooseFile(other));
    expect(stateOf(view)).toMatchObject({
      file: other,
      fileProblem: null,
      plan: null,
      reading: false,
    });

    namesExisting.mockRejectedValue(new Error("sem rede"));
    await startRead(view);
    await waitFor(() => expect(stateOf(view).fileProblem).not.toBeNull());
    act(() => actionsOf(view).chooseFile(csvFile("terceiro.csv")));
    expect(stateOf(view).fileProblem).toBeNull();
  });

  it("o arquivo acima do limite diz que é grande demais sem ler nem chamar o servidor", async () => {
    const arrayBuffer = vi.fn();
    const big = {
      arrayBuffer,
      size: IMPORT_MAX_BYTES + 1,
    } as unknown as File;
    const view = mount();
    await readChosen(view, big);
    expect(stateOf(view).fileProblem).toBe(
      IMPORT_FILE_PROBLEM_MESSAGES.too_large
    );
    expect(stateOf(view).reading).toBe(false);
    expect(stateOf(view).step).toEqual({ kind: "file" });
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(namesExisting).not.toHaveBeenCalled();
  });

  it("quando a loja não responde, a leitura volta com o problema da leitura e o passo do arquivo", async () => {
    namesExisting.mockRejectedValue(new Error("sem rede"));
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(stateOf(view).fileProblem).not.toBeNull());
    expect(stateOf(view).fileProblem).toContain("os produtos da loja");
    expect(stateOf(view).reading).toBe(false);
    expect(stateOf(view).step).toEqual({ kind: "file" });
  });

  it("uma leitura boa leva à prévia com a linha a enviar e o dono lê o plano", async () => {
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(stateOf(view).plan?.toSend).toHaveLength(1);
    expect(namesExisting).toHaveBeenCalledWith({
      names: ["Camiseta"],
      organizationId: "org-a",
    });
    expect(readPlan).toHaveBeenCalledWith({ organizationId: "org-a" });
  });

  it("com a assinatura fora do ar, o plano não é lido e não há ajuda de limite", async () => {
    organizationState.billingSelfService = false;
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).not.toHaveBeenCalled();
    expect(stateOf(view).limitHelp).toBeNull();
  });

  it("quem não gerencia a assinatura não lê o plano e é mandado ao dono", async () => {
    organizationState.role = "seller";
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(readPlan).not.toHaveBeenCalled();
    expect(stateOf(view).limitHelp).toEqual({
      action: "ask_owner",
      usage: null,
    });
  });

  it("o dono de uma loja Free recebe a ajuda de limite com o uso lido do plano", async () => {
    readPlan.mockResolvedValue({
      accessEndsAt: null,
      limits: { goals: 1, images: 50, variants: 50 },
      nextCharge: null,
      state: "free",
      usage: { goals: 0, images: 0, variants: 47 },
    });
    const view = mount();
    await readChosen(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "preview" })
    );
    expect(stateOf(view).limitHelp).toEqual({
      action: "upgrade",
      usage: { max: 50, subject: "variants", used: 47 },
    });
  });

  it("a resposta de leitura velha não pousa sobre o arquivo novo", async () => {
    const slow = deferred<{ names: string[] }>();
    namesExisting.mockReturnValue(slow.promise);
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    expect(stateOf(view).reading).toBe(true);

    const other = csvFile("outro.csv");
    act(() => actionsOf(view).chooseFile(other));
    slow.resolve({ names: [] });
    await settle();
    expect(stateOf(view)).toMatchObject({
      file: other,
      plan: null,
      reading: false,
      step: { kind: "file" },
    });
  });

  it("a resposta de leitura velha não pousa depois de recomeçar", async () => {
    const slow = deferred<{ names: string[] }>();
    namesExisting.mockReturnValue(slow.promise);
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(namesExisting).toHaveBeenCalledTimes(1));
    act(() => actionsOf(view).reset());
    slow.resolve({ names: [] });
    await settle();
    expect(stateOf(view)).toMatchObject({
      file: null,
      plan: null,
      reading: false,
      step: { kind: "file" },
    });
  });
});

describe("useProductImport: a corrida que envia as linhas", () => {
  it("confirmar sem plano não abre uma corrida", () => {
    const view = mount();
    act(() => actionsOf(view).confirm());
    expect(runImport).not.toHaveBeenCalled();
  });

  it("confirmar com plano sem linha a enviar não abre uma corrida", async () => {
    namesExisting.mockResolvedValue({ names: ["Camiseta"] });
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(stateOf(view).plan).not.toBeNull());
    expect(stateOf(view).plan?.toSend).toHaveLength(0);
    act(() => actionsOf(view).confirm());
    expect(runImport).not.toHaveBeenCalled();
  });

  it("um segundo início não manda as linhas duas vezes e, ao terminar, avisa uma vez", async () => {
    const first = deferred<ImportStop>();
    runImport.mockReturnValue(first.promise);
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));

    act(() => actionsOf(view).continueRun());
    expect(runImport).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve({ kind: "done" });
      await first.promise;
    });
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({ kind: "result", limit: false })
    );
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it("a conexão que cai com a corrida de pé aborta, e a parada vira pausa offline", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));
    expect(runSignal().aborted).toBe(false);

    view.rerender({ online: false });
    expect(runSignal().aborted).toBe(true);

    await act(async () => {
      pending.resolve({ kind: "aborted" });
      await pending.promise;
    });
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({
        kind: "paused",
        pause: { kind: "offline" },
      })
    );
  });

  it("parar depois da linha aborta e a pausa é a de parada", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));

    act(() => actionsOf(view).stop());
    expect(runSignal().aborted).toBe(true);

    await act(async () => {
      pending.resolve({ kind: "aborted" });
      await pending.promise;
    });
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({
        kind: "paused",
        pause: { kind: "stopped" },
      })
    );
  });

  it("sem resposta e com a conexão de pé, a tela continua duas vezes e depois pausa como interrompida", async () => {
    // teto de 6 voltas: sem o limite da tela o laço termina em "done" e o teste falha em vez de travar
    runImport.mockImplementation(() =>
      Promise.resolve(
        runImport.mock.calls.length > 6
          ? ({ kind: "done" } satisfies ImportStop)
          : ({
              error: new Error("x"),
              kind: "interrupted",
            } satisfies ImportStop)
      )
    );
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({
        kind: "paused",
        pause: { kind: "interrupted" },
      })
    );
    expect(runImport).toHaveBeenCalledTimes(3);
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it("sem resposta e sem conexão, a tela não continua: pausa como offline", async () => {
    runImport.mockResolvedValue({
      error: new Error("x"),
      kind: "interrupted",
    } satisfies ImportStop);
    const view = mount(false);
    await readAndConfirm(view);
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({
        kind: "paused",
        pause: { kind: "offline" },
      })
    );
    expect(runImport).toHaveBeenCalledTimes(1);
  });
});

describe("useProductImport: sair da página e segurar a troca", () => {
  it("sair da página aborta a corrida e nada avisa depois", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));

    view.unmount();
    expect(runSignal().aborted).toBe(true);

    await act(async () => {
      pending.resolve({ kind: "done" });
      await pending.promise;
    });
    expect(onEntered).not.toHaveBeenCalled();
  });

  it("o arquivo escolhido segura a troca de versão e recomeçar a solta", () => {
    const view = mount();
    expect(hasUnsentWork()).toBe(false);
    act(() => actionsOf(view).chooseFile(csvFile()));
    expect(hasUnsentWork()).toBe(true);
    act(() => actionsOf(view).reset());
    expect(hasUnsentWork()).toBe(false);
  });
});

describe("useProductImport: pular a linha que travou, terminar e segurar a troca em cada passo", () => {
  const BUSY_RESUME_AT = 1_800_000_000_000;

  const twoRowsFile = () =>
    new File([`${importTemplateCsv()}Camiseta\nBoné\n`], "dois.csv", {
      type: "text/csv",
    });

  // a corrida parada por falta de conexão: sem corrida de pé, a linha que travou pode ser deixada de fora
  async function pausedOffline() {
    runImport.mockResolvedValue({
      error: new Error("x"),
      kind: "interrupted",
    } satisfies ImportStop);
    const view = mount(false);
    await readChosen(view, twoRowsFile());
    await waitFor(() => expect(stateOf(view).plan).not.toBeNull());
    act(() => actionsOf(view).confirm());
    await waitFor(() =>
      expect(stateOf(view).step).toEqual({
        kind: "paused",
        pause: { kind: "offline" },
      })
    );
    return view;
  }

  it("pular sem corrida não faz nada", () => {
    const view = mount();
    act(() => actionsOf(view).skip());
    expect(runImport).not.toHaveBeenCalled();
    expect(stateOf(view).run).toBeNull();
  });

  it("pular com a linha a caminho não a deixa de fora", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockReturnValue(pending.promise);
    const view = mount();
    await readChosen(view, twoRowsFile());
    await waitFor(() => expect(stateOf(view).plan).not.toBeNull());
    act(() => actionsOf(view).confirm());
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(1));

    act(() => actionsOf(view).skip());

    expect(stateOf(view).run?.skipped.size).toBe(0);
    expect(stateOf(view).run?.nextIndex).toBe(0);
    expect(runImport).toHaveBeenCalledTimes(1);
  });

  it("pular na pausa deixa a linha de fora e segue com a seguinte", async () => {
    const view = await pausedOffline();
    expect(runImport).toHaveBeenCalledTimes(1);
    runImport.mockResolvedValue({ kind: "done" } satisfies ImportStop);

    act(() => actionsOf(view).skip());

    expect(stateOf(view).run?.skipped.size).toBe(1);
    expect(stateOf(view).run?.nextIndex).toBe(1);
    await waitFor(() => expect(runImport).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(stateOf(view).step.kind).toBe("result"));
  });

  it("terminar na pausa mostra o resultado sem o aviso do limite do plano", async () => {
    const view = await pausedOffline();
    act(() => actionsOf(view).finish());
    expect(stateOf(view).step).toEqual({ kind: "result", limit: false });
  });

  it("a conexão que cai na pausa de espera (a loja ocupada) aborta a corrida", async () => {
    const pending = deferred<ImportStop>();
    runImport.mockImplementation(
      (_run: ImportRun, options: { onPause?: (at: number | null) => void }) => {
        options.onPause?.(BUSY_RESUME_AT);
        return pending.promise;
      }
    );
    const view = mount();
    await readAndConfirm(view);
    await waitFor(() => expect(stateOf(view).step.kind).toBe("paused_busy"));
    expect(runSignal().aborted).toBe(false);

    view.rerender({ online: false });

    expect(runSignal().aborted).toBe(true);
  });

  it("segura a troca de versão na prévia, na corrida, na espera e na pausa, e solta no resultado", async () => {
    const pending = deferred<ImportStop>();
    let pauseRun: (at: number | null) => void = () => undefined;
    runImport.mockImplementation(
      (_run: ImportRun, options: { onPause?: (at: number | null) => void }) => {
        pauseRun = options.onPause ?? pauseRun;
        return pending.promise;
      }
    );
    const view = mount();
    await readChosen(view);
    await waitFor(() => expect(stateOf(view).step.kind).toBe("preview"));
    expect(hasUnsentWork()).toBe(true);

    act(() => actionsOf(view).back());
    act(() => actionsOf(view).chooseFile(null));
    expect(stateOf(view).step.kind).toBe("file");
    expect(hasUnsentWork()).toBe(false);

    await readAndConfirm(view);
    await waitFor(() => expect(stateOf(view).step.kind).toBe("running"));
    expect(hasUnsentWork()).toBe(true);

    act(() => pauseRun(BUSY_RESUME_AT));
    expect(stateOf(view).step.kind).toBe("paused_busy");
    expect(hasUnsentWork()).toBe(true);

    await act(async () => {
      pending.resolve({ kind: "aborted" });
      await pending.promise;
    });
    await waitFor(() => expect(stateOf(view).step.kind).toBe("paused"));
    expect(hasUnsentWork()).toBe(true);

    act(() => actionsOf(view).finish());
    expect(stateOf(view).step.kind).toBe("result");
    expect(hasUnsentWork()).toBe(false);
  });
});
