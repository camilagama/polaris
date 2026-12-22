import { afterEach, describe, expect, it, vi } from "vitest";
import {
  logoutDependencies,
  plainLogoutDependencies,
} from "./logout-dependencies";
import { startLogout } from "./logout-flow";

const DEVICE_ID = "0199c2d0-0000-7000-8000-0000000000d1";

function runtime() {
  return {
    currentDeviceId: () => DEVICE_ID,
    forgetDevice: vi.fn(),
    inspectLogout: () => Promise.resolve({ readable: true, workspaces: [] }),
  };
}

function effects(endedCurrentSession: boolean) {
  return {
    leave: vi.fn(),
    revoke: vi.fn(() => Promise.resolve({ endedCurrentSession })),
    signOut: vi.fn(() => Promise.reject(new Error("net"))),
  };
}

function online(onLine: boolean) {
  vi.stubGlobal("navigator", { onLine });
}

describe("the device of the logout that went through the runtime", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is the installation's own: it is the one revoked, online", async () => {
    online(true);
    const given = effects(false);
    const deps = await logoutDependencies(runtime(), given);
    if (!deps) {
      throw new Error("no dependencies");
    }
    expect(deps.device.id).toBe(DEVICE_ID);
    await startLogout(deps);
    expect(given.revoke).toHaveBeenCalledWith(DEVICE_ID);
  });

  it("uses the revocation it was given: one that ended the session lets the person leave although the sign-out failed", async () => {
    online(true);
    const given = effects(true);
    const deps = await logoutDependencies(runtime(), given);
    if (!deps) {
      throw new Error("no dependencies");
    }
    expect(await startLogout(deps)).toEqual({ status: "signed_out" });
    expect(given.leave).toHaveBeenCalledTimes(1);
  });

  it("follows the connection of the browser", async () => {
    const deps = await logoutDependencies(runtime(), effects(false));
    online(false);
    expect(deps?.device.isOnline()).toBe(false);
    online(true);
    expect(deps?.device.isOnline()).toBe(true);
  });
});

describe("the device of the logout with no runtime", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has no id, so nothing is revoked even online", async () => {
    online(true);
    const given = effects(true);
    const deps = plainLogoutDependencies(given);
    expect(deps.device.id).toBeNull();
    await startLogout(deps);
    expect(given.revoke).not.toHaveBeenCalled();
  });

  it("follows the connection of the browser", () => {
    const deps = plainLogoutDependencies(effects(false));
    online(false);
    expect(deps.device.isOnline()).toBe(false);
    online(true);
    expect(deps.device.isOnline()).toBe(true);
  });
});
