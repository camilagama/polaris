import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Browser } from "webdriverio";
import { replaceByTouchAndKey } from "./suite";

interface Pointer {
  isTrusted: boolean;
  pointerType: string;
}

interface Device {
  /** A seleção do foco se perde e a tecla junta o dígito. */
  appends?: boolean;
  clickError?: Error;
  ignoresSettings?: boolean;
  initial?: string;
  keepsFocusOut?: boolean;
  platform?: "android" | "ios";
  secondTouchValue?: string;
}

function fakeDevice({
  appends = false,
  clickError,
  ignoresSettings = false,
  initial = "1",
  keepsFocusOut = false,
  platform = "ios",
  secondTouchValue,
}: Device = {}) {
  const listeners: ((event: Pointer) => void)[] = [];
  const state: { focused: boolean; selected: boolean; value: string } = {
    focused: false,
    selected: false,
    value: initial,
  };
  let settings: Record<string, boolean> = {};

  const receive = (event: Pointer) => {
    for (const listener of listeners) {
      listener(event);
    }
    if (state.focused) {
      state.selected = false;
      state.value = secondTouchValue ?? state.value;
    } else if (!keepsFocusOut) {
      state.focused = true;
      state.selected = !appends;
    }
  };
  const finger = () => receive({ isTrusted: true, pointerType: "touch" });

  const field = {
    addEventListener: (_: string, listener: (event: Pointer) => void) => {
      listeners.push(listener);
    },
    addValue: () => {
      throw new Error("addValue move o cursor sozinho");
    },
    click: () => {
      if (clickError) {
        return Promise.reject(clickError);
      }
      if (
        platform === "ios" &&
        settings.nativeWebTap &&
        settings.nativeWebTapStrict
      ) {
        finger();
      } else {
        receive({ isTrusted: false, pointerType: "mouse" });
      }
      return Promise.resolve();
    },
    isFocused: () => Promise.resolve(state.focused),
    scrollIntoView: () => undefined,
    setValue: () => {
      throw new Error("setValue limpa o campo");
    },
    get value() {
      return state.value;
    },
    waitForClickable: () => Promise.resolve(),
    waitForExist: () => Promise.resolve(),
  };

  let pointerType = "mouse";
  const pointer = {
    down: () => pointer,
    move: () => pointer,
    pause: () => pointer,
    perform: () => {
      receive({ isTrusted: true, pointerType });
      return Promise.resolve();
    },
    up: () => pointer,
  };

  const browser = {
    action: (
      _: "pointer",
      options?: { parameters: { pointerType: string } }
    ) => {
      pointerType = options?.parameters.pointerType ?? "mouse";
      return pointer;
    },
    execute: (script: (...args: unknown[]) => unknown, ...args: unknown[]) =>
      Promise.resolve(script(...args)),
    isIOS: platform === "ios",
    keys: (key: string) => {
      state.value = state.selected ? key : state.value + key;
      state.selected = false;
      return Promise.resolve();
    },
    pause: () => Promise.resolve(),
    updateSettings: (next: Record<string, boolean>) => {
      if (!ignoresSettings) {
        settings = { ...settings, ...next };
      }
      return Promise.resolve();
    },
    waitUntil: async (
      condition: () => Promise<boolean>,
      options?: { timeoutMsg?: string }
    ) => {
      if (!(await condition())) {
        throw new Error(options?.timeoutMsg ?? "tempo esgotado");
      }
      return true;
    },
  };

  return {
    run: () =>
      replaceByTouchAndKey(
        browser as unknown as Browser,
        field as unknown as WebdriverIO.Element
      ),
    settings: () => settings,
    state,
  };
}

describe("quantidade preenchida: tocar e digitar troca o número", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { activeElement: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(["ios", "android"] as const)(
    "passa no %s sem setValue nem addValue",
    async (platform) => {
      const device = fakeDevice({ platform });
      await device.run();
      expect(device.state.value).toBe("2");
    }
  );

  it("devolve o toque do iOS ao padrão depois do passo", async () => {
    const device = fakeDevice();
    await device.run();
    expect(device.settings()).toEqual({
      nativeWebTap: false,
      nativeWebTapStrict: false,
    });
  });

  it("devolve o toque do iOS ao padrão quando o toque falha", async () => {
    const device = fakeDevice({ clickError: new Error("sem toque") });
    await expect(device.run()).rejects.toThrow("sem toque");
    expect(device.settings()).toEqual({
      nativeWebTap: false,
      nativeWebTapStrict: false,
    });
  });

  it("reprova o campo que junta o dígito e diz o valor lido", async () => {
    await expect(fakeDevice({ appends: true }).run()).rejects.toThrow(
      'depois de tocar e digitar "2", a quantidade devia ser "2" e o valor lido foi "12"'
    );
  });

  it("reprova a quantidade que não abre em 1", async () => {
    await expect(fakeDevice({ initial: "3" }).run()).rejects.toThrow(
      'antes do toque, a quantidade devia ser "1" e o valor lido foi "3"'
    );
  });

  it("reprova o toque que não deixa o foco no campo", async () => {
    await expect(fakeDevice({ keepsFocusOut: true }).run()).rejects.toThrow(
      'o toque não deu o foco à quantidade (valor lido "1")'
    );
  });

  it("reprova o clique por script no lugar do toque", async () => {
    await expect(fakeDevice({ ignoresSettings: true }).run()).rejects.toThrow(
      'o campo não recebeu um toque de dedo: chegou ["script"] (valor lido "1")'
    );
  });

  it("reprova o segundo toque que muda o valor", async () => {
    await expect(fakeDevice({ secondTouchValue: "21" }).run()).rejects.toThrow(
      'depois do segundo toque, a quantidade devia ser "2" e o valor lido foi "21"'
    );
  });
});
