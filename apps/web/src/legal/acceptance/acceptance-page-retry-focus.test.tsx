// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ legalStatus: vi.fn() }));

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

import type { PendingLegalDocument } from "./acceptance-model";
import { AcceptancePage } from "./acceptance-page";

const WAITS_MS = 1500 + 4000;
const PENDING: { pending: PendingLegalDocument[] } = {
  pending: [
    {
      changes: null,
      document: "terms",
      effectiveFrom: "2026-11-01",
      version: 1,
    },
    {
      changes: null,
      document: "privacy",
      effectiveFrom: "2026-11-01",
      version: 1,
    },
  ],
};

const busy = () => ({ code: "SERVICE_UNAVAILABLE", status: 503 });
const READ_LINK = /^Ler/;

interface Deferred {
  reject: (reason: unknown) => void;
  resolve: (value: unknown) => void;
}

function holdNextRead(): Deferred {
  let held: Deferred | undefined;
  rpc.legalStatus.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held = { reject, resolve };
      })
  );
  return {
    reject: (reason) => held?.reject(reason),
    resolve: (value) => held?.resolve(value),
  };
}

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function openInError() {
  rpc.legalStatus.mockRejectedValueOnce(busy());
  rpc.legalStatus.mockRejectedValueOnce(busy());
  rpc.legalStatus.mockRejectedValueOnce(busy());
  render(<AcceptancePage />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(WAITS_MS);
  });
  const retry = screen.getByRole("button", { name: "Tentar novamente" });
  act(() => {
    retry.focus();
  });
  expect(document.activeElement).toBe(retry);
  return retry;
}

function titleElement() {
  return screen.getByRole("heading", { level: 1 });
}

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
  rpc.legalStatus.mockReset();
});

describe("o foco do aceite dos termos ao tentar de novo", () => {
  it("o toque em Tentar novamente leva o foco ao título durante a leitura e ele fica lá quando os termos chegam", async () => {
    await openInError();
    const read = holdNextRead();

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await settle();

    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(document.activeElement).toBe(titleElement());

    await act(async () => {
      read.resolve(PENDING);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(document.activeElement).toBe(titleElement());
  });

  it("uma nova falha dá o foco ao aviso de erro, como antes", async () => {
    await openInError();
    rpc.legalStatus.mockRejectedValue(busy());
    const read = holdNextRead();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await settle();
    expect(document.activeElement).toBe(titleElement());

    await act(async () => {
      read.reject(busy());
      await vi.advanceTimersByTimeAsync(WAITS_MS);
    });

    const alert = screen.getByRole("alert");
    expect(document.activeElement).toBe(alert);
  });

  it("sem conexão, com o foco no botão: a volta da conexão relê sozinha e o foco vai ao título", async () => {
    onLine = false;
    rpc.legalStatus.mockRejectedValue(busy());
    render(<AcceptancePage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WAITS_MS);
    });
    const retry = screen.getByRole("button", { name: "Tentar novamente" });
    act(() => {
      retry.focus();
    });
    rpc.legalStatus.mockReset();
    const read = holdNextRead();

    onLine = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(titleElement());

    await act(async () => {
      read.resolve(PENDING);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(document.activeElement).toBe(titleElement());
  });

  it("abrir a tela não leva o foco ao título", async () => {
    rpc.legalStatus.mockResolvedValue(PENDING);
    render(<AcceptancePage />);
    await settle();

    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it("quem já foi a um link Ler fica nele durante a leitura e, quando a lista chega e o link sai, o foco vai ao título", async () => {
    await openInError();
    const [link] = screen.getAllByRole("link", { name: READ_LINK });
    if (!link) {
      throw new Error("link Ler ausente");
    }
    act(() => {
      link.focus();
    });
    const read = holdNextRead();

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await settle();
    expect(document.activeElement).toBe(link);

    await act(async () => {
      read.resolve(PENDING);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(titleElement());
  });
});
