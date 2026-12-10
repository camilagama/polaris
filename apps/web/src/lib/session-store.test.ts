// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionStore } from "./session-store";

const KEY = "polaris.test.session-store";

describe("sessionStore", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("devolve o sessionStorage da janela: grava e lê de volta no sessionStorage", () => {
    const store = sessionStore();
    expect(store).not.toBeNull();

    store?.setItem(KEY, "valor");

    expect(store?.getItem(KEY)).toBe("valor");
    expect(window.sessionStorage.getItem(KEY)).toBe("valor");
    expect(window.localStorage.getItem(KEY)).toBeNull();

    store?.removeItem(KEY);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  describe("quando o navegador recusa o armazenamento", () => {
    const original = Object.getOwnPropertyDescriptor(window, "sessionStorage");

    afterEach(() => {
      if (original) {
        Object.defineProperty(window, "sessionStorage", original);
      }
    });

    it("devolve null se o getter de window.sessionStorage lança", () => {
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      });

      expect(sessionStore()).toBeNull();
    });

    it("devolve null se a janela não tem sessionStorage", () => {
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        value: undefined,
      });

      expect(sessionStore()).toBeNull();
    });
  });
});
