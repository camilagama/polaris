import { securityHeaders } from "@polaris/http-security";
import { describe, expect, it, vi } from "vitest";
import {
  type AssetsBinding,
  isBuiltAssetRequest,
  serveBuiltAsset,
} from "./built-assets";

const get = (path: string) => new Request(`https://app.example${path}`);

const assetsAnswering = (response: Response): AssetsBinding => ({
  fetch: vi.fn(() => Promise.resolve(response)),
});

describe("isBuiltAssetRequest", () => {
  it("does not take a path that only has /assets/ further down for a file of the build", () => {
    expect(isBuiltAssetRequest(get("/vendas/assets/a.js"))).toBe(false);
    expect(isBuiltAssetRequest(get("/x/assets/"))).toBe(false);
  });
});

describe("serveBuiltAsset, what is a page and what is a file", () => {
  it("takes the shell for a page whatever the case of its media type", async () => {
    const shell = new Response("<!doctype html>", {
      headers: { "Content-Type": "TEXT/HTML; charset=utf-8" },
    });
    const response = await serveBuiltAsset(
      get("/assets/a-1.js"),
      assetsAnswering(shell)
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not found");
  });

  it("serves a 200 that names no media type as the file it is", async () => {
    const file = new Response(new Uint8Array([1, 2, 3]));
    expect(file.headers.has("Content-Type")).toBe(false);
    const response = await serveBuiltAsset(
      get("/assets/a-1.wasm"),
      assetsAnswering(file)
    );
    expect(response.status).toBe(200);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);
  });

  it("keeps an error of the platform that is an HTML page as that error, not as a missing file", async () => {
    const failure = new Response("<html>erro</html>", {
      headers: { "Content-Type": "text/html; charset=utf-8" },
      status: 500,
    });
    const response = await serveBuiltAsset(
      get("/assets/a-1.js"),
      assetsAnswering(failure)
    );
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("<html>erro</html>");
  });

  it("closes the body of the shell it throws away", async () => {
    const cancelled = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      cancel: cancelled,
      pull(controller) {
        controller.enqueue(new TextEncoder().encode("<!doctype html>"));
      },
    });
    const shell = new Response(body, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
    await serveBuiltAsset(get("/assets/a-1.js"), assetsAnswering(shell));
    expect(cancelled).toHaveBeenCalledTimes(1);
  });
});

describe("serveBuiltAsset, the policy of each answer", () => {
  it("gives the answers of the Worker itself the policy of the api and the files the one of the shell", async () => {
    const api = securityHeaders("api");
    const shell = securityHeaders("app-shell");
    expect(api["Content-Security-Policy"]).not.toBe(
      shell["Content-Security-Policy"]
    );

    const refused = await serveBuiltAsset(
      new Request("https://app.example/assets/a-1.js", { method: "POST" }),
      assetsAnswering(new Response("x"))
    );
    expect(refused.headers.get("Content-Security-Policy")).toBe(
      api["Content-Security-Policy"]
    );

    const missing = await serveBuiltAsset(
      get("/assets/a-1.js"),
      assetsAnswering(new Response(null, { status: 404 }))
    );
    expect(missing.headers.get("Content-Security-Policy")).toBe(
      api["Content-Security-Policy"]
    );

    const file = await serveBuiltAsset(
      get("/assets/a-1.js"),
      assetsAnswering(
        new Response("export default 1", {
          headers: { "Content-Type": "text/javascript" },
        })
      )
    );
    expect(file.headers.get("Content-Security-Policy")).toBe(
      shell["Content-Security-Policy"]
    );
  });
});
