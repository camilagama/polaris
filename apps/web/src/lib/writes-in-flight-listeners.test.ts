import { describe, expect, it } from "vitest";
import {
  subscribeWrites,
  trackWrite,
  writesInFlight,
} from "./writes-in-flight";

function pending() {
  let finish: (value: string) => void = () => undefined;
  let fail: (reason: Error) => void = () => undefined;
  const promise = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { fail, finish, promise };
}

describe("o contador de escritas visto por quem escuta a mudança", () => {
  it("quem escuta já lê o valor novo: 1 ao começar a escrita e 0 ao terminar", async () => {
    const seen: number[] = [];
    const stop = subscribeWrites(() => {
      seen.push(writesInFlight());
    });
    const write = pending();
    const call = trackWrite(["sale", "confirm"], () => write.promise);
    write.finish("ok");
    await call;
    stop();
    expect(seen).toEqual([1, 0]);
  });

  it("quem escuta já lê o valor novo também quando a escrita falha", async () => {
    const seen: number[] = [];
    const stop = subscribeWrites(() => {
      seen.push(writesInFlight());
    });
    const write = pending();
    const call = trackWrite(["sale", "confirm"], () => write.promise);
    write.fail(new Error("rede"));
    await expect(call).rejects.toThrow("rede");
    stop();
    expect(seen).toEqual([1, 0]);
  });

  it("duas escritas ao mesmo tempo contam dois, e cada resposta desconta uma", async () => {
    const first = pending();
    const second = pending();
    const seen: number[] = [];
    const stop = subscribeWrites(() => {
      seen.push(writesInFlight());
    });
    const callFirst = trackWrite(["sale", "confirm"], () => first.promise);
    const callSecond = trackWrite(["sale", "cancel"], () => second.promise);
    expect(writesInFlight()).toBe(2);
    first.finish("a");
    await callFirst;
    expect(writesInFlight()).toBe(1);
    second.finish("b");
    await callSecond;
    expect(writesInFlight()).toBe(0);
    stop();
    expect(seen).toEqual([1, 2, 1, 0]);
  });
});
