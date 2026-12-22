// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearSessionMarker,
  readSessionMarker,
  writeSessionMarker,
} from "./session-marker";

describe("the session marker in the browser's own storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("lives under the key a browser that already ran the app wrote", () => {
    writeSessionMarker("ativa");
    expect(localStorage.getItem("polaris.sessionMarker")).toBe("ativa");
    localStorage.setItem("polaris.sessionMarker", "saiu");
    expect(readSessionMarker()).toBe("saiu");
  });

  it("clears the marker of the browser's storage when called with no storage", () => {
    localStorage.setItem("polaris.sessionMarker", "ativa");
    clearSessionMarker();
    expect(localStorage.getItem("polaris.sessionMarker")).toBeNull();
    expect(readSessionMarker()).toBeNull();
  });
});
