// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { followSystemTheme, THEME_STORAGE_KEY } from "./theme";

const originalMatchMedia = window.matchMedia;

function stubSystem(startsDark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    matches: startsDark,
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => query,
    writable: true,
  });
  return {
    setSystemDark(dark: boolean) {
      query.matches = dark;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

const rootIsDark = () => document.documentElement.classList.contains("dark");

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.body.classList.remove("dark");
});

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.body.classList.remove("dark");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
    writable: true,
  });
});

describe("followSystemTheme called as main.tsx calls it, with no arguments", () => {
  it("puts the dark class on <html> from the system and follows it until stopped", () => {
    const system = stubSystem(true);
    const stop = followSystemTheme();
    expect(rootIsDark()).toBe(true);
    expect(document.body.classList.contains("dark")).toBe(false);

    system.setSystemDark(false);
    expect(rootIsDark()).toBe(false);
    system.setSystemDark(true);
    expect(rootIsDark()).toBe(true);

    stop();
    system.setSystemDark(false);
    expect(rootIsDark()).toBe(true);
  });

  it("reads the choice kept in the browser's localStorage, whatever the system says", () => {
    const system = stubSystem(true);
    window.localStorage.setItem(THEME_STORAGE_KEY, "claro");
    followSystemTheme();
    expect(rootIsDark()).toBe(false);

    window.localStorage.setItem(THEME_STORAGE_KEY, "escuro");
    system.setSystemDark(false);
    expect(rootIsDark()).toBe(true);
  });
});
