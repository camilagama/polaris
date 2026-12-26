// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ acceptLegal: vi.fn(), legalStatus: vi.fn() }));

vi.mock("../../lib/orpc", () => ({ orpcClient: { account: rpc } }));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
}));
vi.mock("../../offline/runtime/logout-control", () => ({
  SignedInAs: () => null,
}));
vi.mock("../../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));

import { AcceptancePage } from "./acceptance-page";
import {
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_LOAD_FAILED,
  ACCEPTANCE_OFFLINE,
  ACCEPTANCE_VERSION_CHANGED,
} from "./acceptance-texts";

/** As duas esperas entre as três tentativas de uma leitura. */
const WAITS_MS = 1500 + 4000;
const PENDING = {
  pending: [
    { changes: null, document: "terms", effectiveFrom: null, version: 3 },
    { changes: null, document: "privacy", effectiveFrom: null, version: 2 },
  ],
};
const NEWER = {
  pending: [
    { changes: null, document: "terms", effectiveFrom: null, version: 4 },
    { changes: null, document: "privacy", effectiveFrom: null, version: 2 },
  ],
};

type Outage = "servidor" | "conexão";

let onLine = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  onLine = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  vi.stubGlobal("location", {
    assign: vi.fn(),
    pathname: "/aceite",
    replace: vi.fn(),
    search: "",
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rpc.acceptLegal.mockReset();
  rpc.legalStatus.mockReset();
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** A leitura seguinte (as três tentativas) falha por inteiro. */
function failNextRead(outage: Outage) {
  onLine = outage === "servidor";
  rpc.legalStatus.mockRejectedValue(
    outage === "servidor"
      ? { code: "SERVICE_UNAVAILABLE", status: 503 }
      : new TypeError("Failed to fetch")
  );
}

/** A caixa marcada, o envio descobre a versão nova e a releitura que vem em seguida falha. */
async function changeVersionThenFailToRead(outage: Outage) {
  rpc.legalStatus.mockResolvedValueOnce(PENDING);
  render(<AcceptancePage />);
  await advance(0);
  rpc.acceptLegal.mockRejectedValueOnce({
    code: "CONFLICT",
    data: { reason: "legal_version_mismatch" },
    status: 409,
  });
  failNextRead(outage);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: ACCEPTANCE_CONTINUE }));
  // a releitura só começa quando o act do envio termina: as esperas dela vêm num segundo avanço
  await advance(0);
  await advance(WAITS_MS);
  expectReadFailure(outage);
}

function expectReadFailure(outage: Outage) {
  expect(screen.getByRole("alert").textContent).toBe(
    outage === "servidor" ? ACCEPTANCE_LOAD_FAILED : ACCEPTANCE_OFFLINE
  );
  expect(screen.queryByRole("checkbox")).toBeNull();
}

function pressRetry() {
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
}

async function retryAndFail(outage: Outage) {
  failNextRead(outage);
  pressRetry();
  await advance(0);
  await advance(WAITS_MS);
  expectReadFailure(outage);
}

async function retryAndRead() {
  onLine = true;
  rpc.legalStatus.mockResolvedValue(NEWER);
  pressRetry();
  await advance(0);
}

async function reconnectAndRead() {
  onLine = true;
  rpc.legalStatus.mockResolvedValue(NEWER);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
  });
}

function expectNewFormWithNotice() {
  const notice = screen.getByRole("alert");
  expect(notice.textContent).toBe(ACCEPTANCE_VERSION_CHANGED);
  expect(document.activeElement).toBe(notice);
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe(
    "false"
  );
  expect(
    screen.getByText("Versão 4. Em vigor desde:", { exact: false })
  ).toBeTruthy();
}

describe("os termos mudam com a tela aberta e a releitura falha", () => {
  it.each(["servidor", "conexão"] as const)(
    "falha de %s e Tentar novamente: o formulário volta com o aviso e a caixa desmarcada",
    async (outage) => {
      await changeVersionThenFailToRead(outage);

      await retryAndRead();

      expectNewFormWithNotice();
    }
  );

  it("sem conexão, a volta dela traz o formulário com o aviso", async () => {
    await changeVersionThenFailToRead("conexão");

    await reconnectAndRead();

    expectNewFormWithNotice();
  });

  it.each([
    ["servidor", "servidor", "Tentar novamente", retryAndRead],
    ["conexão", "servidor", "Tentar novamente", retryAndRead],
    ["servidor", "conexão", "Tentar novamente", retryAndRead],
    ["servidor", "conexão", "a volta da conexão", reconnectAndRead],
  ] as const)(
    "duas falhas seguidas (%s, depois %s) e %s: o aviso continua",
    async (first, second, _path, readAgain) => {
      await changeVersionThenFailToRead(first);
      await retryAndFail(second);

      await readAgain();

      expectNewFormWithNotice();
    }
  );
});

describe("falha só na primeira leitura, sem mudança de termos", () => {
  it.each([
    ["servidor", "Tentar novamente", retryAndRead],
    ["conexão", "Tentar novamente", retryAndRead],
    ["conexão", "a volta da conexão", reconnectAndRead],
  ] as const)(
    "falha de %s e %s: o formulário chega sem aviso",
    async (outage, _path, readAgain) => {
      failNextRead(outage);
      render(<AcceptancePage />);
      await advance(WAITS_MS);
      expectReadFailure(outage);
      await retryAndFail(outage);

      await readAgain();

      expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe(
        "false"
      );
      expect(screen.queryByRole("alert")).toBeNull();
    }
  );
});
