// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listRefusal } from "../data-export/data-export-model";
import type { ClosedStore } from "./closed-store-model";
import { PANEL_LOAD_FAILED_TEXT } from "./closed-store-model";

const server = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  listClosed: vi.fn(),
  listClosedExports: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    dataExport: {
      listClosed: server.listClosedExports,
      requestClosed: vi.fn(),
    },
    organization: {
      closedStatus: server.closedStatus,
      listClosed: server.listClosed,
      recoverClosure: vi.fn(),
    },
  },
}));
// the brakes of the tab count retries on the clock, which every test here starts at the same instant
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      mayRetryRead: () => true,
    },
  };
});
vi.mock("../offline/runtime/runtime-provider", () => ({
  IdleRuntimeProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
vi.mock("../offline/runtime/logout-control", () => ({
  LogoutControl: () => null,
}));
vi.mock("./closed-queue-section", () => ({
  ClosedQueueSection: () => null,
}));

const { ClosedStorePage } = await import("./closed-store-page");

const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const STORE_ID = "0199c2d0-0000-7000-8000-00000000a001";
const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: STORE_ID,
  name: "Loja do teste",
  phase: "closed",
  recoverUntil: "2026-12-06T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-11-20T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const COPY = {
  errorCode: null,
  expiresAt: "2026-12-16T14:40:00.000Z",
  files: [{ name: "dados.json", ordinal: 1, sizeBytes: 820_400 }],
  formats: ["json"],
  id: "0199c2d0-0000-7000-8000-0000000000aa",
  mode: "closed",
  requestedAt: "2026-12-15T14:10:00.000Z",
  status: "ready",
};
const STATUS_TITLE = "Situação";
const COPY_FILE = /dados\.json/;
const PASSING = new ORPCError("SERVICE_UNAVAILABLE");
const REFUSAL = new ORPCError("FORBIDDEN");

const READS = [
  {
    answer: { organization: STORE },
    label: "closedStatus (the store of the address)",
    search: `?loja=${STORE_ID}`,
    server: server.closedStatus,
  },
  {
    answer: { organizations: [STORE] },
    label: "listClosed (the stores of the account)",
    search: "",
    server: server.listClosed,
  },
];

function mountPage(search: string) {
  window.history.replaceState(null, "", `/loja-encerrada${search}`);
  return render(<ClosedStorePage />);
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.closedStatus.mockResolvedValue({ organization: STORE });
  server.listClosed.mockResolvedValue({ organizations: [STORE] });
  server.listClosedExports.mockResolvedValue({ exports: [COPY] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each(READS)("Loja encerrada: the panel reads $label", (read) => {
  it("reads again after a passing failure: the panel appears and no error does", async () => {
    read.server
      .mockReset()
      .mockRejectedValueOnce(PASSING)
      .mockResolvedValue(read.answer);

    mountPage(read.search);
    await pass(0);
    expect(read.server).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(STATUS_TITLE)).toBeNull();
    expect(screen.queryByText(PANEL_LOAD_FAILED_TEXT)).toBeNull();

    await pass(2000);
    expect(read.server).toHaveBeenCalledTimes(2);
    expect(screen.getByText(STATUS_TITLE)).toBeTruthy();
    expect(screen.queryByText(PANEL_LOAD_FAILED_TEXT)).toBeNull();
    expect(screen.queryAllByRole("alert")).toEqual([]);
  });

  it("three failures in a row show today's error after exactly three calls", async () => {
    read.server.mockReset().mockRejectedValue(PASSING);

    mountPage(read.search);
    await pass(0);
    await pass(2000);
    await pass(5000);

    expect(read.server).toHaveBeenCalledTimes(3);
    expect(screen.getByText(PANEL_LOAD_FAILED_TEXT)).toBeTruthy();
    await pass(20_000);
    expect(read.server).toHaveBeenCalledTimes(3);
  });

  it("a refusal is one call and the error at once", async () => {
    read.server.mockReset().mockRejectedValue(REFUSAL);

    mountPage(read.search);
    await pass(0);

    expect(read.server).toHaveBeenCalledTimes(1);
    expect(screen.getByText(PANEL_LOAD_FAILED_TEXT)).toBeTruthy();
    await pass(20_000);
    expect(read.server).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen during the wait makes no further call", async () => {
    read.server.mockReset().mockRejectedValue(PASSING);

    const view = mountPage(read.search);
    await pass(0);
    expect(read.server).toHaveBeenCalledTimes(1);

    view.unmount();
    await pass(20_000);
    expect(read.server).toHaveBeenCalledTimes(1);
  });
});

describe("Loja encerrada: the list of the copy of the data", () => {
  const search = `?loja=${STORE_ID}`;
  const listError = (error: unknown) => listRefusal(error);

  it("reads again after a passing failure: the copy appears and no error does", async () => {
    server.listClosedExports
      .mockReset()
      .mockRejectedValueOnce(PASSING)
      .mockResolvedValue({ exports: [COPY] });

    mountPage(search);
    await pass(0);
    expect(server.listClosedExports).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(listError(PASSING))).toBeNull();

    await pass(2000);
    expect(server.listClosedExports).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(COPY_FILE).length).toBeGreaterThan(0);
    expect(screen.queryByText(listError(PASSING))).toBeNull();
  });

  it("three failures in a row show today's error after exactly three calls", async () => {
    server.listClosedExports.mockReset().mockRejectedValue(PASSING);

    mountPage(search);
    await pass(0);
    await pass(2000);
    await pass(5000);

    expect(server.listClosedExports).toHaveBeenCalledTimes(3);
    expect(screen.getByText(listError(PASSING))).toBeTruthy();
    await pass(20_000);
    expect(server.listClosedExports).toHaveBeenCalledTimes(3);
  });

  it("a refusal is one call and the error at once", async () => {
    server.listClosedExports.mockReset().mockRejectedValue(REFUSAL);

    mountPage(search);
    await pass(0);

    expect(server.listClosedExports).toHaveBeenCalledTimes(1);
    expect(screen.getByText(listError(REFUSAL))).toBeTruthy();
    await pass(20_000);
    expect(server.listClosedExports).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen during the wait makes no further call", async () => {
    server.listClosedExports.mockReset().mockRejectedValue(PASSING);

    const view = mountPage(search);
    await pass(0);
    expect(server.listClosedExports).toHaveBeenCalledTimes(1);

    view.unmount();
    await pass(20_000);
    expect(server.listClosedExports).toHaveBeenCalledTimes(1);
  });
});
