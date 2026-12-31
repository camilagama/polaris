// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Outbox } from "../outbox/outbox";
import type { LocalWorkspace } from "./use-local-workspace";
import { useReadAgainAfterSend } from "./use-read-again-after-send";

interface Kept {
  commandId: string;
}

/** A reading of the queue that answers when the test says so. */
function held() {
  let resolve: (kept: Kept[]) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<Kept[]>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const SALE_A = { commandId: "venda-a" };
const SALE_B = { commandId: "venda-b" };
const SALE_C = { commandId: "venda-c" };

const outbox = {} as Outbox;
let readings: ReturnType<typeof held>[] = [];
const read = () => {
  const reading = held();
  readings.push(reading);
  return reading.promise;
};
const readAgain = vi.fn<(left: Kept[]) => void>();

function Screen({ workspace }: { workspace: LocalWorkspace }): null {
  useReadAgainAfterSend(workspace, read, readAgain);
  return null;
}

let root: Root;

/** The device changed: the screen gets a new view of the same store and asks for the queue again. */
function lookAtTheQueue() {
  const workspace = { stores: { outbox } } as LocalWorkspace;
  const asked = readings.length;
  act(() => {
    root.render(<Screen workspace={workspace} />);
  });
  const reading = readings[asked];
  if (!reading) {
    throw new Error("a fila não foi lida");
  }
  return {
    answers: (...kept: Kept[]) =>
      act(async () => {
        reading.resolve(kept);
        await reading.promise;
      }),
    fails: () =>
      act(async () => {
        reading.reject(new Error("aparelho não leu"));
        await reading.promise.catch(() => undefined);
      }),
  };
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  readings = [];
  readAgain.mockClear();
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

describe("useReadAgainAfterSend", () => {
  it("o que saiu junto é avisado numa chamada só, com tudo", async () => {
    await lookAtTheQueue().answers(SALE_A, SALE_B, SALE_C);

    await lookAtTheQueue().answers(SALE_C);

    expect(readAgain.mock.calls).toEqual([[[SALE_A, SALE_B]]]);
  });

  it("uma leitura que falha não apaga o que se sabia: a saída é avisada na leitura seguinte", async () => {
    await lookAtTheQueue().answers(SALE_A);
    await lookAtTheQueue().fails();

    await lookAtTheQueue().answers();

    expect(readAgain.mock.calls).toEqual([[[SALE_A]]]);
  });

  it("uma leitura antiga que responde depois da nova não conta: a venda não é avisada de novo", async () => {
    await lookAtTheQueue().answers(SALE_A);
    const older = lookAtTheQueue();
    await lookAtTheQueue().answers();
    await older.answers(SALE_A);

    await lookAtTheQueue().answers();

    expect(readAgain.mock.calls).toEqual([[[SALE_A]]]);
  });
});
