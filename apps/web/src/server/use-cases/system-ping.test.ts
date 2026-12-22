import { describe, expect, it } from "vitest";
import { pingSystem } from "./system-ping";

describe("pingSystem", () => {
  it("answers pong, the body that the contract and the staging smoke test expect of system.ping", () => {
    expect(pingSystem()).toStrictEqual({ message: "pong" });
  });
});
