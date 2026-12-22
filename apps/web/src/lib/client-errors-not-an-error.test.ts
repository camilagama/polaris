import { describe, expect, it, vi } from "vitest";
import {
  type ClientErrorEnvironment,
  createClientErrorReporter,
} from "./client-errors";

function setup() {
  const send = vi.fn<(body: string) => void>();
  const environment: ClientErrorEnvironment = {
    address: () => ({ pathname: "/sales", search: "" }),
    enabled: true,
    online: () => true,
    origin: () => "https://app.example",
    release: undefined,
    send,
    sentry: { active: () => false, reportRender: vi.fn() },
  };
  return { report: createClientErrorReporter(environment), send };
}

describe("o que foi lançado e não é um Error", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
  ])("relata %s lançado numa tela como Other", (_label, thrown) => {
    const { report, send } = setup();

    report(thrown, { kind: "error" });

    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(send.mock.calls[0]?.[0]))).toMatchObject({
      errorName: "Other",
      kind: "error",
    });
  });

  it("um objeto qualquer com name de rede não é falha de rede", () => {
    const { report, send } = setup();

    report({ name: "AbortError" }, { kind: "error" });

    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(send.mock.calls[0]?.[0]))).toMatchObject({
      errorName: "Other",
    });
  });
});
