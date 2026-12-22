import { beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({
  isOnline: vi.fn<() => boolean>(),
  mayRetryRead: vi.fn<() => boolean>(),
}));

vi.mock("./browser-connection", () => ({ browserConnection: connection }));

import { NoWorkerAnswerError } from "./connection";
import { readWithRetry } from "./read-with-retry";

const waits: number[] = [];
const options = {
  random: () => 0.5,
  wait: (ms: number) => {
    waits.push(ms);
    return Promise.resolve();
  },
};

function failingOnce() {
  return vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockRejectedValueOnce(new NoWorkerAnswerError("unproven"))
    .mockResolvedValue("ok");
}

describe("readWithRetry with the connection of the tab", () => {
  beforeEach(() => {
    waits.length = 0;
    connection.isOnline.mockReset().mockReturnValue(true);
    connection.mayRetryRead.mockReset().mockReturnValue(true);
  });

  it("tries again after a connection failure while the tab is online and the brakes allow it", async () => {
    const read = failingOnce();
    await expect(readWithRetry(read, options)).resolves.toBe("ok");
    expect(read).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([1500]);
    expect(connection.mayRetryRead).toHaveBeenCalledTimes(1);
  });

  it("does not wait for a try the tab knows is offline: the return to the network reads again", async () => {
    connection.isOnline.mockReturnValue(false);
    const read = failingOnce();
    await expect(readWithRetry(read, options)).rejects.toBeInstanceOf(
      NoWorkerAnswerError
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it("gives the failure to the screen when the brakes of the tab say no", async () => {
    connection.mayRetryRead.mockReturnValue(false);
    const read = failingOnce();
    await expect(readWithRetry(read, options)).rejects.toBeInstanceOf(
      NoWorkerAnswerError
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });
});
