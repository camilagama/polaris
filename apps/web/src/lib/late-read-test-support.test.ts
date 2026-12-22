import { afterEach, describe, expect, it, vi } from "vitest";
import {
  settleLateRead,
  settleLateReadOutsideAct,
} from "./late-read-test-support";

const ACT_FLAG = "IS_REACT_ACT_ENVIRONMENT";
const originalFlag = Reflect.get(globalThis, ACT_FLAG);

afterEach(() => {
  vi.useRealTimers();
  Reflect.set(globalThis, ACT_FLAG, originalFlag);
});

function chainOfMicrotasks(steps: number, done: () => void) {
  let chain = Promise.resolve();
  for (let step = 0; step < steps; step += 1) {
    chain = chain.then(() => undefined);
  }
  chain.then(done);
}

const HELPERS = [
  ["settleLateReadOutsideAct", settleLateReadOutsideAct],
  ["settleLateRead", settleLateRead],
] as const;

describe.each(HELPERS)("%s", (_name, settle) => {
  it("chama o que libera a leitura antiga uma vez, com o relógio falso ligado", async () => {
    const release = vi.fn(() => {
      expect(vi.isFakeTimers()).toBe(true);
    });
    await settle(release);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("deixa o relógio real ao terminar", async () => {
    await settle();
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("esgota o que a leitura antiga dispara: um temporizador de 0 ms e uma fila longa de promessas", async () => {
    let timerFired = false;
    let chainDone = false;
    await settle(() => {
      setTimeout(() => {
        timerFired = true;
      }, 0);
      chainOfMicrotasks(40, () => {
        chainDone = true;
      });
    });
    expect(timerFired).toBe(true);
    expect(chainDone).toBe(true);
  });
});

describe("a bandeira de ambiente do act", () => {
  it("fica ligada enquanto a resposta atrasada chega e volta ao valor de antes", async () => {
    Reflect.set(globalThis, ACT_FLAG, false);
    let inside: unknown;
    await settleLateRead(() => {
      inside = Reflect.get(globalThis, ACT_FLAG);
    });
    expect(inside).toBe(true);
    expect(Reflect.get(globalThis, ACT_FLAG)).toBe(false);
  });

  it("volta a ficar sem valor quando não havia", async () => {
    Reflect.set(globalThis, ACT_FLAG, undefined);
    await settleLateRead();
    expect(Reflect.get(globalThis, ACT_FLAG)).toBeUndefined();
  });

  it("volta ao valor de antes mesmo quando a liberação falha", async () => {
    Reflect.set(globalThis, ACT_FLAG, false);
    await settleLateRead(() => {
      throw new Error("falhou");
    }).catch(() => undefined);
    expect(Reflect.get(globalThis, ACT_FLAG)).toBe(false);
    expect(vi.isFakeTimers()).toBe(false);
  });

  it("não é mexida pelo auxiliar que roda sem React montado", async () => {
    Reflect.set(globalThis, ACT_FLAG, false);
    let inside: unknown;
    await settleLateReadOutsideAct(() => {
      inside = Reflect.get(globalThis, ACT_FLAG);
    });
    expect(inside).toBe(false);
  });
});
