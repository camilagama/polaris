// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChallengeRetry } from "./challenge-retry";
import type { Challenge } from "./turnstile";

type ChallengeState = Challenge["state"];

const retryScript = vi.fn();

function challengeIn(state: ChallengeState): Challenge {
  return {
    containerRef: { current: null },
    getToken: () => Promise.resolve(null),
    retry: retryScript,
    state,
  };
}

let input: HTMLInputElement;
let slotRef: RefObject<HTMLElement | null>;

function mountForm() {
  const form = document.createElement("form");
  const slot = document.createElement("div");
  input = document.createElement("input");
  form.append(input, slot);
  document.body.append(form);
  slotRef = { current: slot };
}

function mountHook() {
  return renderHook(
    ({ state }: { state: ChallengeState }) =>
      useChallengeRetry(challengeIn(state), slotRef),
    { initialProps: { state: "blocked" as ChallengeState } }
  );
}

type Mounted = ReturnType<typeof mountHook>;

function stateNow(mounted: Mounted, state: ChallengeState) {
  mounted.rerender({ state });
}

function clickRetry(mounted: Mounted) {
  act(() => {
    mounted.result.current.retry();
  });
}

beforeEach(() => {
  retryScript.mockReset();
  mountForm();
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("useChallengeRetry", () => {
  it("o render do clique, com o estado velho, não encerra o retrying", () => {
    const mounted = mountHook();

    clickRetry(mounted);

    expect(retryScript).toHaveBeenCalledTimes(1);
    expect(mounted.result.current.retrying).toBe(true);

    stateNow(mounted, "blocked");

    expect(mounted.result.current.retrying).toBe(true);
    expect(document.activeElement).not.toBe(input);
  });

  it("quando o script chega, o retrying acaba e o foco vai para o primeiro campo do formulário", () => {
    const mounted = mountHook();
    clickRetry(mounted);
    stateNow(mounted, "blocked");

    stateNow(mounted, "loading");

    expect(mounted.result.current.retrying).toBe(true);

    stateNow(mounted, "idle");

    expect(mounted.result.current.retrying).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it("se o desafio bloqueia de novo, só o retrying acaba e o foco não mexe", () => {
    const mounted = mountHook();
    clickRetry(mounted);

    stateNow(mounted, "loading");
    stateNow(mounted, "blocked");

    expect(mounted.result.current.retrying).toBe(false);
    expect(document.activeElement).not.toBe(input);
  });

  it("a segunda tentativa espera de novo pelo loading", () => {
    const mounted = mountHook();
    clickRetry(mounted);
    stateNow(mounted, "loading");
    stateNow(mounted, "idle");
    input.blur();
    expect(mounted.result.current.retrying).toBe(false);

    clickRetry(mounted);

    expect(retryScript).toHaveBeenCalledTimes(2);
    expect(mounted.result.current.retrying).toBe(true);

    stateNow(mounted, "idle");

    expect(mounted.result.current.retrying).toBe(true);
    expect(document.activeElement).not.toBe(input);

    stateNow(mounted, "loading");
    stateNow(mounted, "idle");

    expect(mounted.result.current.retrying).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it("sem slot, quando o script chega o retrying acaba sem erro", () => {
    slotRef = { current: null };
    const mounted = mountHook();
    clickRetry(mounted);

    stateNow(mounted, "loading");
    stateNow(mounted, "idle");

    expect(mounted.result.current.retrying).toBe(false);
    expect(document.activeElement).not.toBe(input);
  });
});
