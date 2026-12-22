import { describe, expect, it } from "vitest";
import { createSystemRoutes } from "./system";

describe("the readiness check", () => {
  it("answers 200 with the ready status and declares no release, even with the switch on", async () => {
    const response = await createSystemRoutes("9b3d37ed5c22").request(
      "/ready",
      {},
      { RELEASE_HEADER_ENABLED: "true" }
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ready" });
    expect(response.headers.has("X-Polaris-Release")).toBe(false);
    expect(response.headers.has("Cache-Control")).toBe(false);
  });
});
