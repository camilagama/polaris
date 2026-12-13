import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openBrowserDataChannel } from "./data-channel";

class FakeChannel extends EventTarget {
  static instances: FakeChannel[] = [];
  readonly name: string;
  readonly posted: unknown[] = [];
  closed = false;

  constructor(name: string) {
    super();
    this.name = name;
    FakeChannel.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  close(): void {
    this.closed = true;
  }
}

function openedChannel(): FakeChannel {
  const [channel] = FakeChannel.instances;
  if (channel === undefined) {
    throw new Error("BroadcastChannel was not constructed");
  }
  return channel;
}

describe("openBrowserDataChannel", () => {
  beforeEach(() => {
    FakeChannel.instances = [];
    vi.stubGlobal("BroadcastChannel", FakeChannel);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens the browser channel under the name it was given", () => {
    openBrowserDataChannel("polaris-data-a");

    expect(FakeChannel.instances).toHaveLength(1);
    expect(openedChannel().name).toBe("polaris-data-a");
  });

  it("calls the listener on each message from another tab until the subscription is stopped", () => {
    const channel = openBrowserDataChannel("polaris-data-a");
    const listener = vi.fn();

    const stop = channel.subscribe(listener);
    openedChannel().dispatchEvent(new MessageEvent("message"));
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
    openedChannel().dispatchEvent(new MessageEvent("message"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("posts only the news that the rows changed", () => {
    const channel = openBrowserDataChannel("polaris-data-a");

    channel.post();

    expect(openedChannel().posted).toEqual(["changed"]);
  });

  it("closes the browser channel", () => {
    const channel = openBrowserDataChannel("polaris-data-a");

    channel.close();

    expect(openedChannel().closed).toBe(true);
  });
});
