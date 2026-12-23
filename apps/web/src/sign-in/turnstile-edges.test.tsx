// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Challenge } from "./turnstile";

interface WidgetOptions {
  "after-interactive-callback": () => void;
  "before-interactive-callback": () => void;
  callback: (token: string) => void;
  "expired-callback": () => void;
}

const execute = vi.fn();
const appended: HTMLScriptElement[] = [];
let options: WidgetOptions;
let challenge: Challenge;
// the script load is kept in the module: each test takes a fresh one
let turnstile: typeof import("./turnstile");

function installFakeTurnstile(draw?: () => string) {
  window.turnstile = {
    execute,
    remove: vi.fn(),
    render: (_container, given) => {
      options = given as unknown as WidgetOptions;
      return draw ? draw() : "w1";
    },
    reset: vi.fn(),
  };
}

function Harness() {
  challenge = turnstile.useChallenge("site-key-teste", "login");
  return <div ref={challenge.containerRef} />;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount() {
  const view = render(<Harness />);
  await flush();
  return view;
}

async function scriptEvent(index: number, type: "error" | "load") {
  await act(async () => {
    appended[index]?.dispatchEvent(new Event(type));
    await Promise.resolve();
  });
  await flush();
}

beforeEach(async () => {
  vi.resetModules();
  turnstile = await import("./turnstile");
  execute.mockClear();
  appended.length = 0;
  vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
    for (const node of nodes) {
      const script = node as HTMLScriptElement;
      script.remove = () => undefined;
      appended.push(script);
    }
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "turnstile");
});

describe("o script do desafio", () => {
  it("é um só na página, mesmo que outro formulário monte antes de ele carregar", async () => {
    const first = await mount();
    first.unmount();
    await mount();

    expect(appended).toHaveLength(1);
  });

  it("que carrega sem a API deixa bloqueado, e tentar de novo pede outro", async () => {
    await mount();
    await scriptEvent(0, "load");
    expect(challenge.state).toBe("blocked");

    act(() => challenge.retry());
    await flush();
    expect(appended).toHaveLength(2);

    installFakeTurnstile();
    await scriptEvent(1, "load");
    expect(challenge.state).toBe("idle");
  });

  it("pedido de novo mostra carregando, não o aviso de bloqueio", async () => {
    await mount();
    await scriptEvent(0, "error");
    expect(challenge.state).toBe("blocked");

    act(() => challenge.retry());
    await flush();
    expect(challenge.state).toBe("loading");
  });
});

describe("o widget do desafio", () => {
  it("que avisa a saída do modo interativo depois do token não volta a confirmar", async () => {
    installFakeTurnstile();
    await mount();

    let token!: Promise<string | null>;
    act(() => {
      token = challenge.getToken();
    });
    act(() => options.callback("tok"));
    await act(async () => {
      await token;
    });
    act(() => options["after-interactive-callback"]());

    expect(challenge.state).toBe("idle");
  });

  it("que avisa a saída do modo interativo depois dos 60 s não volta a confirmar", async () => {
    installFakeTurnstile();
    await mount();
    vi.useFakeTimers();

    let result!: ReturnType<typeof turnstile.challengeToken>;
    act(() => {
      result = turnstile.challengeToken(challenge);
    });
    act(() => options["before-interactive-callback"]());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await expect(result).resolves.toEqual({ failure: "challenge" });
    act(() => options["after-interactive-callback"]());

    expect(challenge.state).toBe("idle");
  });

  it("com o token vencido não mostra aviso: o envio seguinte pede outro", async () => {
    installFakeTurnstile();
    await mount();

    act(() => options["expired-callback"]());

    expect(challenge.state).toBe("idle");
  });

  it("que não se desenha recusa o envio como bloqueado, na hora", async () => {
    installFakeTurnstile(() => {
      throw new Error("render");
    });
    await mount();
    expect(challenge.state).toBe("blocked");

    let result!: ReturnType<typeof turnstile.challengeToken>;
    act(() => {
      result = turnstile.challengeToken(challenge);
    });

    expect(execute).not.toHaveBeenCalled();
    await expect(result).resolves.toEqual({ failure: "blocked" });
  });
});
