// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useChallengeRetry } from "./challenge-retry";
import type { Challenge } from "./turnstile";

const retry = () => undefined;

function mountLoading() {
  const form = document.createElement("form");
  const input = document.createElement("input");
  const slot = document.createElement("div");
  form.append(input, slot);
  document.body.append(form);
  const slotRef = { current: slot };
  const mounted = renderHook(
    ({ state }: { state: Challenge["state"] }) =>
      useChallengeRetry(
        {
          containerRef: { current: null },
          getToken: () => Promise.resolve(null),
          retry,
          state,
        },
        slotRef
      ),
    { initialProps: { state: "loading" as Challenge["state"] } }
  );
  return { input, mounted };
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("useChallengeRetry na primeira carga do script", () => {
  it("nasce sem tentativa em andamento, ou o aviso de bloqueio apareceria sozinho", () => {
    const { mounted } = mountLoading();

    expect(mounted.result.current.retrying).toBe(false);
  });

  it("não puxa o foco para o formulário quando o script chega sem ninguém ter tentado de novo", () => {
    const { input, mounted } = mountLoading();

    mounted.rerender({ state: "idle" });

    expect(document.activeElement).not.toBe(input);
  });
});
