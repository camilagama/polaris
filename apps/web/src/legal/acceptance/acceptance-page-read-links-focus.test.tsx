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
const READ_LINK = /^Ler/;

function openReading() {
  let resolve: (value: unknown) => void = () => undefined;
  rpc.legalStatus.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  render(<AcceptancePage />);
  const [link] = screen.getAllByRole("link", { name: READ_LINK });
  if (!link) {
    throw new Error("link Ler ausente");
  }
  return {
    arrive: () =>
      act(async () => {
        resolve(PENDING);
        await vi.advanceTimersByTimeAsync(0);
      }),
    link,
  };
}

function titleElement() {
  return screen.getByRole("heading", { level: 1 });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.stubGlobal("location", {
    assign: vi.fn(),
    pathname: "/aceite",
    replace: vi.fn(),
    search: "",
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rpc.legalStatus.mockReset();
});

describe("o foco do aceite dos termos quando os links Ler saem", () => {
  it("com o foco num link Ler, a chegada da lista leva o foco ao título", async () => {
    const { arrive, link } = openReading();
    act(() => {
      link.focus();
    });
    expect(document.activeElement).toBe(link);

    await arrive();

    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(titleElement());
  });

  it("com a janela sem foco na chegada (o link recebe o blur da janela), o foco está no título", async () => {
    const { arrive, link } = openReading();
    act(() => {
      link.focus();
    });
    fireEvent.blur(link);
    expect(document.activeElement).toBe(link);

    await arrive();

    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(document.activeElement).toBe(titleElement());
  });

  it("com o foco em outro controle na chegada, não mexe nele", async () => {
    const { arrive, link } = openReading();
    const other = document.createElement("button");
    other.textContent = "Outro";
    document.body.append(other);
    act(() => {
      link.focus();
    });
    act(() => {
      other.focus();
    });

    await arrive();

    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect(document.activeElement).toBe(other);
  });
});
