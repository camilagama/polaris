// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dayOfYear,
  ENTRY_ART_DEADLINE_MS,
  forgetEntryArtVisit,
  parseEntryArtList,
} from "./entry-art";
import { EntryScreen } from "./entry-ui";

const NOW = new Date("2027-03-11T15:00:00.000Z");
const ID = "0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6f";
const PICTURE = {
  focus: "center",
  id: ID,
  large: { height: 2000, width: 1600 },
  small: { height: 1000, width: 800 },
};

interface Decode {
  reject: () => void;
  resolve: () => void;
}

const mounted = new Set<() => void>();
let decodes: Decode[] = [];
let fetchMock: ReturnType<typeof vi.fn>;

function answerWithOnePicture() {
  fetchMock.mockImplementation(() =>
    Promise.resolve(Response.json({ images: [PICTURE], version: 1 }))
  );
}

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <EntryScreen title="Entrar">
        <p>formulário</p>
      </EntryScreen>
    );
  });
  const leave = () => {
    mounted.delete(leave);
    act(() => root.unmount());
    host.remove();
  };
  mounted.add(leave);
  const panel = host.querySelector<HTMLElement>("[data-entry-art]");
  if (!panel) {
    throw new Error("a metade direita não foi desenhada");
  }
  return { leave, panel };
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function settleDecode(index: number, ok: boolean) {
  await act(async () => {
    const decode = decodes[index];
    if (!decode) {
      throw new Error(`nenhum decode número ${index}`);
    }
    if (ok) {
      decode.resolve();
    } else {
      decode.reject();
    }
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  forgetEntryArtVisit();
  decodes = [];
  fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestIdleCallback", undefined);
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === "(min-width: 1024px)",
    removeEventListener: () => undefined,
  }));
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(
    () =>
      new Promise<void>((resolve, reject) => {
        decodes.push({ reject: () => reject(new Error("decode")), resolve });
      })
  );
});

afterEach(() => {
  for (const leave of [...mounted]) {
    leave();
  }
  Reflect.deleteProperty(navigator, "connection");
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a lista de imagens com um item fora do contrato", () => {
  it.each([
    ["um id com sobra depois do UUID", { id: `${ID}-x` }],
    ["altura quebrada", { large: { height: 1.5, width: 1600 } }],
    ["altura em texto", { large: { height: "2000", width: 1600 } }],
    ["altura zero", { large: { height: 0, width: 1600 } }],
    ["largura zero", { large: { height: 2000, width: 0 } }],
    ["sem o tamanho pequeno", { small: undefined }],
    ["sem o tamanho grande", { large: undefined }],
  ])("não é imagem nenhuma: %s", (_case, wrong) => {
    expect(parseEntryArtList({ images: [PICTURE] })).toHaveLength(1);
    expect(parseEntryArtList({ images: [{ ...PICTURE, ...wrong }] })).toEqual(
      []
    );
  });
});

describe("o dia da imagem", () => {
  it("é o do aparelho, não o de UTC, à noite em São Paulo", () => {
    vi.stubEnv("TZ", "America/Sao_Paulo");
    // 22:30 of the 11th of March there, already the 12th in UTC
    expect(dayOfYear(new Date("2027-03-12T01:30:00.000Z"))).toBe(69);
  });
});

describe("quando pedir a lista", () => {
  it("num navegador que nunca fica ocioso, pede antes do prazo do desenho", async () => {
    vi.stubGlobal(
      "requestIdleCallback",
      (task: () => void, options?: { timeout?: number }) =>
        window.setTimeout(task, options?.timeout ?? 3_600_000)
    );
    vi.stubGlobal("cancelIdleCallback", (handle: number) =>
      window.clearTimeout(handle)
    );
    mount();
    await advance(ENTRY_ART_DEADLINE_MS / 2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("pede num navegador que informa a conexão sem economia de dados", async () => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: false },
    });
    mount();
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("a imagem já mostrada, na próxima tela de entrada", () => {
  it("decodifica de novo e cai no desenho se falhar, sem ficar com a imagem quebrada", async () => {
    answerWithOnePicture();
    const first = mount();
    await advance(1);
    await settleDecode(0, true);
    first.leave();

    const next = mount();
    expect(next.panel.dataset.artState).toBe("loading");
    await settleDecode(1, false);
    expect(next.panel.dataset.artState).toBe("reserve");
  });
});

describe("a tela abandonada não decide pela visita", () => {
  it("o prazo de 3 s dela não troca por desenho a imagem que a tela seguinte mostrou", async () => {
    answerWithOnePicture();
    const abandoned = mount();
    await advance(1);
    abandoned.leave();

    const next = mount();
    await advance(1);
    await settleDecode(1, true);
    expect(next.panel.dataset.artState).toBe("shown");
    await advance(ENTRY_ART_DEADLINE_MS);
    next.leave();

    expect(mount().panel.dataset.artState).toBe("loading");
  });

  it("o pedido cancelado ao sair deixa a tela seguinte pedir a lista", async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        })
    );
    const abandoned = mount();
    await advance(1);
    abandoned.leave();
    await advance(0);

    expect(mount().panel.dataset.artState).toBe("waiting");
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uma decodificação que falha depois de sair deixa a tela seguinte tentar de novo", async () => {
    answerWithOnePicture();
    const abandoned = mount();
    await advance(1);
    abandoned.leave();
    await settleDecode(0, false);

    expect(mount().panel.dataset.artState).toBe("waiting");
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
