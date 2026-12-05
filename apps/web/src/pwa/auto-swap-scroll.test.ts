// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepScrollForReload, restoreScrollAfterSwap } from "./auto-swap";

const SCROLL_KEY = "polarisSwapScroll";
const RESTORE_FOR_MS = 5000;
const START = new Date(2026, 11, 5, 9, 0, 0).getTime();

let scrollX = 0;
let scrollY = 0;
let frames: (() => void)[] = [];
let scrollTo: ReturnType<typeof vi.fn>;

function setScroll(x: number, y: number) {
  scrollX = x;
  scrollY = y;
}

/** Runs the frame callbacks that were waiting; the ones they ask for wait for the next call. */
function nextFrame() {
  const waiting = frames;
  frames = [];
  for (const run of waiting) {
    run();
  }
}

let clock = START;

function elapse(ms: number) {
  clock += ms;
  vi.setSystemTime(clock);
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  clock = START;
  scrollX = 0;
  scrollY = 0;
  frames = [];
  vi.spyOn(window, "scrollX", "get").mockImplementation(() => scrollX);
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollY);
  scrollTo = vi.fn((x: number, y: number) => {
    setScroll(x, y);
  });
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    frames.push(run);
    return frames.length;
  });
  window.history.replaceState(null, "");
});

afterEach(() => {
  for (const type of ["keydown", "pointerdown", "touchstart", "wheel"]) {
    window.dispatchEvent(new Event(type));
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("keepScrollForReload", () => {
  it("grava a posição na entrada do histórico", () => {
    setScroll(12, 480);
    keepScrollForReload();
    expect(window.history.state).toEqual({ [SCROLL_KEY]: { x: 12, y: 480 } });
  });

  it("mantém as outras chaves do estado", () => {
    window.history.replaceState({ aba: "vendas", n: 3 }, "");
    setScroll(0, 900);
    keepScrollForReload();
    expect(window.history.state).toEqual({
      aba: "vendas",
      n: 3,
      [SCROLL_KEY]: { x: 0, y: 900 },
    });
  });

  it("com o estado nulo grava só a posição", () => {
    window.history.replaceState(null, "");
    setScroll(5, 6);
    keepScrollForReload();
    expect(window.history.state).toEqual({ [SCROLL_KEY]: { x: 5, y: 6 } });
  });

  it("com o estado que não é objeto grava só a posição", () => {
    window.history.replaceState("texto", "");
    setScroll(5, 6);
    keepScrollForReload();
    expect(window.history.state).toEqual({ [SCROLL_KEY]: { x: 5, y: 6 } });
  });
});

describe("restoreScrollAfterSwap sem posição utilizável", () => {
  it("sem posição guardada não faz nada", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    restoreScrollAfterSwap();
    nextFrame();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it("com posição malformada não faz nada e deixa a chave onde estava", () => {
    const malformed = { aba: "vendas", [SCROLL_KEY]: { x: "texto", y: 10 } };
    window.history.replaceState(malformed, "");
    const replaceState = vi.spyOn(window.history, "replaceState");
    restoreScrollAfterSwap();
    nextFrame();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(replaceState).not.toHaveBeenCalled();
    expect(window.history.state).toEqual(malformed);
  });
});

describe("restoreScrollAfterSwap com posição inválida", () => {
  it.each([
    { name: "y que não é número", saved: { x: 0, y: "texto" } },
    { name: "chave que é nulo", saved: null },
    { name: "chave que é número", saved: 5 },
  ])("com $name não faz nada e deixa o estado como estava", ({ saved }) => {
    const state = { [SCROLL_KEY]: saved };
    window.history.replaceState(state, "");
    restoreScrollAfterSwap();
    nextFrame();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(window.history.state).toEqual(state);
  });
});

describe("restoreScrollAfterSwap com posição", () => {
  it("tira a chave e mantém as outras", () => {
    window.history.replaceState(
      { aba: "vendas", [SCROLL_KEY]: { x: 0, y: 700 } },
      ""
    );
    restoreScrollAfterSwap();
    expect(window.history.state).toEqual({ aba: "vendas" });
  });

  it("se não sobra nada, deixa o estado nulo", () => {
    window.history.replaceState({ [SCROLL_KEY]: { x: 0, y: 700 } }, "");
    restoreScrollAfterSwap();
    expect(window.history.state).toBeNull();
  });

  it("leva a tela à posição na primeira passada de quadro", () => {
    window.history.replaceState({ [SCROLL_KEY]: { x: 20, y: 700 } }, "");
    restoreScrollAfterSwap();
    expect(scrollTo).not.toHaveBeenCalled();
    nextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(20, 700);
  });

  it.each([
    { at: [20, 700.4], name: "y" },
    { at: [20.9, 700], name: "x" },
    { at: [20.5, 699.5], name: "x e y" },
  ])(
    "não chama scrollTo se a diferença em $name é menor que 1 px",
    ({ at }) => {
      window.history.replaceState({ [SCROLL_KEY]: { x: 20, y: 700 } }, "");
      setScroll(at[0] ?? 0, at[1] ?? 0);
      restoreScrollAfterSwap();
      nextFrame();
      expect(scrollTo).not.toHaveBeenCalled();
    }
  );

  it.each([
    { at: [20, 699], name: "y" },
    { at: [19, 700], name: "x" },
  ])("chama scrollTo se a diferença em $name é de 1 px", ({ at }) => {
    window.history.replaceState({ [SCROLL_KEY]: { x: 20, y: 700 } }, "");
    setScroll(at[0] ?? 0, at[1] ?? 0);
    restoreScrollAfterSwap();
    nextFrame();
    expect(scrollTo).toHaveBeenCalledWith(20, 700);
  });

  it("segura a posição: se o conteúdo empurra a tela a 3 s, corrige de novo", () => {
    window.history.replaceState({ [SCROLL_KEY]: { x: 0, y: 700 } }, "");
    restoreScrollAfterSwap();
    nextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    elapse(3000);
    setScroll(0, 940);
    nextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 700);
    expect(frames).toHaveLength(1);
  });

  it("em 5.000 ms faz a última correção e não agenda mais quadro", () => {
    window.history.replaceState({ [SCROLL_KEY]: { x: 0, y: 700 } }, "");
    restoreScrollAfterSwap();
    nextFrame();
    elapse(RESTORE_FOR_MS - 1);
    nextFrame();
    expect(frames).toHaveLength(1);
    elapse(1);
    setScroll(0, 940);
    nextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(frames).toHaveLength(0);
    setScroll(0, 1200);
    nextFrame();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it.each(["keydown", "pointerdown", "touchstart", "wheel"])(
    "desiste no primeiro %s",
    (type) => {
      window.history.replaceState({ [SCROLL_KEY]: { x: 0, y: 700 } }, "");
      restoreScrollAfterSwap();
      nextFrame();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new Event(type));
      setScroll(0, 940);
      nextFrame();
      elapse(1000);
      nextFrame();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(frames).toHaveLength(0);
    }
  );
});
