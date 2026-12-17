// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";

const list = vi.hoisted(() => vi.fn());

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(false),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      list: (input: unknown, options: unknown) => list(input, options),
    },
  },
}));

const { CustomersPage } = await import("./customers-page");

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-11-03T15:00:00.000Z");
const LONG_ENOUGH_FOR_THE_RETRIES_MS = 10_000;

interface PendingCall {
  reject: (reason: unknown) => void;
  signal: AbortSignal;
}

/** Every read stays open until the test settles it; an abort rejects it the way a cancelled fetch does. */
function openCalls(): PendingCall[] {
  const calls: PendingCall[] = [];
  list.mockImplementation(
    (_input: unknown, options: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        options.signal.addEventListener("abort", () =>
          reject(new TypeError("Failed to fetch"))
        );
        calls.push({ reject, signal: options.signal });
      })
  );
  return calls;
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function mount() {
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  list.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Clientes: sair da tela com a leitura da lista em curso", () => {
  it("o pedido em curso é cancelado e não é repetido", async () => {
    const calls = openCalls();
    const view = mount();
    await advance(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal.aborted).toBe(false);

    view.unmount();
    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);

    expect(calls[0]?.signal.aborted).toBe(true);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("uma falha que chega depois da saída não é repetida", async () => {
    const calls = openCalls();
    const view = mount();
    await advance(0);
    expect(calls).toHaveLength(1);

    view.unmount();
    calls[0]?.reject(new TypeError("Failed to fetch"));
    await advance(LONG_ENOUGH_FOR_THE_RETRIES_MS);

    expect(list).toHaveBeenCalledTimes(1);
  });
});
