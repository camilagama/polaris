// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserRegisterEnvironment } from "./register";

const registration = {} as unknown as ServiceWorkerRegistration;

function stubServiceWorker(register: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("navigator", { serviceWorker: { register } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.history.replaceState({}, "", "/");
});

describe("the environment of the running page", () => {
  it("reads production, secure context and path from the page and registers through the browser", async () => {
    vi.stubEnv("PROD", true);
    vi.stubGlobal("isSecureContext", true);
    window.history.pushState({}, "", "/vendas");
    const register = vi.fn(() => Promise.resolve(registration));
    stubServiceWorker(register);

    const environment = browserRegisterEnvironment();

    expect(environment).not.toBeNull();
    expect(environment?.isProduction).toBe(true);
    expect(environment?.isSecureContext).toBe(true);
    expect(environment?.pathname).toBe("/vendas");
    expect(environment?.supportsServiceWorker).toBe(true);
    const options = { scope: "/", updateViaCache: "none" as const };
    await expect(environment?.register("/sw.js", options)).resolves.toBe(
      registration
    );
    expect(register).toHaveBeenCalledWith("/sw.js", options);
  });

  it("says so when the browser has no service worker, in development and outside a secure context", () => {
    vi.stubEnv("PROD", false);
    vi.stubGlobal("isSecureContext", false);
    window.history.pushState({}, "", "/offline-outbox-lab");
    vi.stubGlobal("navigator", {});

    const environment = browserRegisterEnvironment();

    expect(environment?.supportsServiceWorker).toBe(false);
    expect(environment?.isProduction).toBe(false);
    expect(environment?.isSecureContext).toBe(false);
    expect(environment?.pathname).toBe("/offline-outbox-lab");
  });

  it("gives nothing where there is no navigator or no window (server)", () => {
    stubServiceWorker(vi.fn());
    vi.stubGlobal("navigator", undefined);
    expect(browserRegisterEnvironment()).toBeNull();

    vi.unstubAllGlobals();
    vi.stubGlobal("window", undefined);
    expect(browserRegisterEnvironment()).toBeNull();
  });
});
