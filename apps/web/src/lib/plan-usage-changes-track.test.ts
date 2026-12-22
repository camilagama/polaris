import { describe, expect, it, vi } from "vitest";
import {
  subscribePlanUsageChanges,
  trackPlanUsageWrite,
} from "./plan-usage-changes";

describe("trackPlanUsageWrite: quando os leitores soltam a leitura", () => {
  it("só avisa depois que a gravação responde, não quando ela sai", async () => {
    const heard = vi.fn();
    const stop = subscribePlanUsageChanges(heard);
    let answer: (value: string) => void = () => undefined;
    const write = trackPlanUsageWrite(
      () =>
        new Promise<string>((resolve) => {
          answer = resolve;
        })
    );
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
    answer("ok");
    await write;
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it("só avisa depois que a gravação falha, não quando ela sai", async () => {
    const heard = vi.fn();
    const stop = subscribePlanUsageChanges(heard);
    let fail: (error: Error) => void = () => undefined;
    const write = trackPlanUsageWrite(
      () =>
        new Promise<string>((_resolve, reject) => {
          fail = reject;
        })
    );
    const outcome = expect(write).rejects.toThrow("rede");
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
    fail(new Error("rede"));
    await outcome;
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });
});
