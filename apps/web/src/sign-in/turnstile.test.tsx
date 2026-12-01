// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Challenge,
  challengeToken,
  type TurnstileAction,
  useChallenge,
} from "./turnstile";

const SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface WidgetOptions {
  action: TurnstileAction;
  "after-interactive-callback": () => void;
  appearance: string;
  "before-interactive-callback": () => void;
  callback: (token: string) => void;
  "error-callback": () => boolean;
  execution: string;
  language: string;
  "refresh-expired": string;
  sitekey: string;
  "timeout-callback": () => void;
  "unsupported-callback": () => void;
}

const calls: string[] = [];
const renderWidget = vi.fn();
const execute = vi.fn();
const reset = vi.fn();
const remove = vi.fn();
let options: WidgetOptions;
let challenge: Challenge;

function installFakeTurnstile() {
  window.turnstile = {
    execute: (widget) => {
      calls.push(`execute:${widget}`);
      execute(widget);
    },
    remove,
    render: (container, given) => {
      renderWidget(container, given);
      options = given as unknown as WidgetOptions;
      return "w1";
    },
    reset: (widget) => {
      calls.push(`reset:${widget}`);
      reset(widget);
    },
  };
}

function Harness({ siteKey }: { siteKey: string | null }) {
  challenge = useChallenge(siteKey, "login");
  return <div ref={challenge.containerRef} />;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(siteKey: string | null = "site-key-teste") {
  const view = render(<Harness siteKey={siteKey} />);
  await flush();
  return view;
}

const appended: HTMLScriptElement[] = [];
const removedScripts = new Set<HTMLScriptElement>();

function scripts() {
  return appended.filter((script) => !removedScripts.has(script));
}

function fire(action: () => void) {
  act(action);
}

beforeEach(() => {
  calls.length = 0;
  renderWidget.mockClear();
  execute.mockClear();
  reset.mockClear();
  remove.mockClear();
  appended.length = 0;
  removedScripts.clear();
  installFakeTurnstile();
  vi.spyOn(document.head, "append").mockImplementation((...nodes) => {
    for (const node of nodes) {
      const script = node as HTMLScriptElement;
      script.remove = () => {
        removedScripts.add(script);
      };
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

describe("useChallenge sem chave do site", () => {
  it("o desafio desligado não carrega nada: idle, getToken devolve null e nenhum script é anexado", async () => {
    Reflect.deleteProperty(window, "turnstile");
    await mount(null);

    expect(challenge.state).toBe("idle");
    await expect(challenge.getToken()).resolves.toBeNull();
    expect(renderWidget).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(0);
  });
});

describe("useChallenge com chave do site", () => {
  it("o widget é desenhado uma vez, explícito, só com interação e com a chave e a ação do formulário", async () => {
    await mount();

    expect(renderWidget).toHaveBeenCalledTimes(1);
    expect(options).toMatchObject({
      action: "login",
      appearance: "interaction-only",
      execution: "execute",
      language: "pt-br",
      "refresh-expired": "manual",
      sitekey: "site-key-teste",
    });
    expect(challenge.state).toBe("idle");
  });

  it("cada envio recebe um token novo: o primeiro só executa, o segundo reinicia o widget antes de executar", async () => {
    await mount();

    let first!: Promise<string | null>;
    fire(() => {
      first = challenge.getToken();
    });
    expect(challenge.state).toBe("checking");
    expect(calls).toEqual(["execute:w1"]);
    expect(reset).not.toHaveBeenCalled();

    fire(() => options.callback("tok-1"));
    await expect(first).resolves.toBe("tok-1");
    await flush();
    expect(challenge.state).toBe("idle");

    let second!: Promise<string | null>;
    fire(() => {
      second = challenge.getToken();
    });
    expect(calls).toEqual(["execute:w1", "reset:w1", "execute:w1"]);

    fire(() => options.callback("tok-2"));
    await expect(second).resolves.toBe("tok-2");
  });

  it("challengeToken entrega o token do envio", async () => {
    await mount();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    fire(() => options.callback("tok"));

    await expect(result).resolves.toEqual({ token: "tok" });
  });

  it("o error-callback é tratado aqui (devolve true) e o envio falha como desafio", async () => {
    await mount();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    let handled: boolean | undefined;
    fire(() => {
      handled = options["error-callback"]();
    });

    expect(handled).toBe(true);
    await expect(result).resolves.toEqual({ failure: "challenge" });
  });

  it("o timeout-callback do widget recusa o envio como desafio", async () => {
    await mount();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    fire(() => options["timeout-callback"]());

    await expect(result).resolves.toEqual({ failure: "challenge" });
  });

  it("o unsupported-callback recusa o envio como bloqueado", async () => {
    await mount();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    fire(() => options["unsupported-callback"]());

    await expect(result).resolves.toEqual({ failure: "blocked" });
  });

  it("um erro qualquer recusado por getToken é falha de desafio, não bloqueio", async () => {
    await expect(
      challengeToken({ getToken: () => Promise.reject(new Error("outro")) })
    ).resolves.toEqual({ failure: "challenge" });
  });

  it("um widget que nunca responde devolve o botão em 60 s, recusado como desafio", async () => {
    await mount();
    vi.useFakeTimers();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    let outcome: "pending" | "settled" = "pending";
    result.then(() => {
      outcome = "settled";
    });
    expect(challenge.state).toBe("checking");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_999);
    });
    expect(outcome).toBe("pending");
    expect(challenge.state).toBe("checking");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await expect(result).resolves.toEqual({ failure: "challenge" });
    expect(challenge.state).toBe("idle");
  });

  it("um segundo envio com o primeiro pendente recusa o primeiro", async () => {
    await mount();

    let first!: ReturnType<typeof challengeToken>;
    let second!: ReturnType<typeof challengeToken>;
    fire(() => {
      first = challengeToken(challenge);
    });
    fire(() => {
      second = challengeToken(challenge);
    });

    await expect(first).resolves.toEqual({ failure: "challenge" });
    await flush();
    expect(challenge.state).toBe("checking");
    fire(() => options.callback("tok-segundo"));
    await expect(second).resolves.toEqual({ token: "tok-segundo" });
    await flush();
    expect(challenge.state).toBe("idle");
  });

  it("o segundo envio pendente é recusado aos 60 s contados do início dele, não do primeiro", async () => {
    await mount();
    vi.useFakeTimers();

    let first!: ReturnType<typeof challengeToken>;
    let second!: ReturnType<typeof challengeToken>;
    fire(() => {
      first = challengeToken(challenge);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    fire(() => {
      second = challengeToken(challenge);
    });
    await expect(first).resolves.toEqual({ failure: "challenge" });
    let outcome: "pending" | "settled" = "pending";
    second.then(() => {
      outcome = "settled";
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_999);
    });
    expect(outcome).toBe("pending");
    expect(challenge.state).toBe("checking");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    await expect(second).resolves.toEqual({ failure: "challenge" });
    expect(challenge.state).toBe("idle");
  });

  it("desafio interativo: before-interactive mostra interactive e after-interactive só volta a checking com envio pendente", async () => {
    await mount();

    fire(() => options["before-interactive-callback"]());
    expect(challenge.state).toBe("interactive");

    fire(() => options["after-interactive-callback"]());
    expect(challenge.state).toBe("interactive");

    let pending!: Promise<string | null>;
    fire(() => {
      pending = challenge.getToken();
    });
    fire(() => options["before-interactive-callback"]());
    expect(challenge.state).toBe("interactive");
    fire(() => options["after-interactive-callback"]());
    expect(challenge.state).toBe("checking");

    fire(() => options.callback("tok"));
    await expect(pending).resolves.toBe("tok");
  });

  it("ao desmontar o widget é removido e o envio pendente é recusado", async () => {
    const view = await mount();

    let result!: ReturnType<typeof challengeToken>;
    fire(() => {
      result = challengeToken(challenge);
    });
    view.unmount();

    expect(remove).toHaveBeenCalledWith("w1");
    await expect(result).resolves.toEqual({ failure: "challenge" });
  });
});

describe("useChallenge com o script bloqueado", () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, "turnstile");
  });

  it("o erro do script deixa blocked, remove o script e recusa o envio; retry pede o script de novo", async () => {
    await mount();

    const [first] = scripts();
    expect(scripts()).toHaveLength(1);
    expect(first?.getAttribute("src")).toBe(SCRIPT_URL);

    await act(async () => {
      first?.dispatchEvent(new Event("error"));
      await Promise.resolve();
    });
    await flush();

    expect(challenge.state).toBe("blocked");
    expect(scripts()).toHaveLength(0);
    await expect(challengeToken(challenge)).resolves.toEqual({
      failure: "blocked",
    });

    fire(() => challenge.retry());
    await flush();
    const [second] = scripts();
    expect(scripts()).toHaveLength(1);
    expect(second?.getAttribute("src")).toBe(SCRIPT_URL);

    installFakeTurnstile();
    await act(async () => {
      second?.dispatchEvent(new Event("load"));
      await Promise.resolve();
    });
    await flush();

    expect(challenge.state).toBe("idle");
    expect(renderWidget).toHaveBeenCalledTimes(1);
  });
});
