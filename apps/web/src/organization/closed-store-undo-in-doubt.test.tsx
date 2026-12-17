// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import { REOPENED_PATH } from "../lib/closed-store-path";
import { PREFERRED_ORGANIZATION_KEY } from "../lib/current-organization-model";
import {
  type ClosedStore,
  PANEL_LOADING_TEXT,
  PANEL_NOT_FOUND_TEXT,
  REFRESH_STATUS_BUTTON,
  UNDO_BUTTON,
  UNDO_CONFIRM,
  UNDO_NOT_RECOVERABLE_UNKNOWN_TEXT,
  UNDO_UNKNOWN_TEXT,
} from "./closed-store-model";

const server = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  listClosed: vi.fn(),
  listClosedExports: vi.fn(),
  recoverClosure: vi.fn(),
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
      recoverClosure: server.recoverClosure,
    },
  },
}));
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
  canRecover: true,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: STORE_ID,
  name: "Loja do teste",
  phase: "closing",
  recoverUntil: "2026-12-20T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-12-14T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const OTHER_STORE: ClosedStore = {
  ...STORE,
  id: "0199c2d0-0000-7000-8000-00000000a002",
  name: "Outra loja",
};
const STATUS_TITLE = "Situação";
const READ_FAILED = new ORPCError("FORBIDDEN");

const READS = [
  {
    empty: { organization: null },
    full: { organization: STORE },
    label: "closedStatus (the store of the address)",
    search: `?loja=${STORE_ID}`,
    server: server.closedStatus,
  },
  {
    empty: { organizations: [] },
    full: { organizations: [STORE] },
    label: "listClosed (the stores of the account)",
    search: "",
    server: server.listClosed,
  },
];

const IN_DOUBT = [
  {
    error: new TypeError("Failed to fetch"),
    label: "no answer",
    notice: UNDO_UNKNOWN_TEXT,
  },
  {
    error: new ORPCError("INTERNAL_SERVER_ERROR"),
    label: "a 500",
    notice: UNDO_UNKNOWN_TEXT,
  },
  {
    error: new ORPCError("SERVICE_UNAVAILABLE"),
    label: "a 503",
    notice: UNDO_UNKNOWN_TEXT,
  },
];

const NOT_RECOVERABLE = new ORPCError("CONFLICT", {
  data: { reason: "closure_not_recoverable" },
  status: 409,
});

let assign: Mock<(url: string | URL) => void>;

function mountPage(search: string) {
  window.history.replaceState(null, "", `/loja-encerrada${search}`);
  return render(<ClosedStorePage />);
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function undoOnce() {
  fireEvent.click(screen.getByRole("button", { name: UNDO_BUTTON }));
  await pass(0);
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: UNDO_CONFIRM }));
  await pass(0);
}

async function refresh() {
  fireEvent.click(screen.getByRole("button", { name: REFRESH_STATUS_BUTTON }));
  await pass(0);
}

function expectNothingFoundNeverSaid() {
  expect(screen.queryByText(PANEL_NOT_FOUND_TEXT)).toBeNull();
}

function expectReopenedOnce() {
  expect(assign).toHaveBeenCalledTimes(1);
  expect(assign).toHaveBeenCalledWith(REOPENED_PATH);
  expect(window.localStorage.getItem(PREFERRED_ORGANIZATION_KEY)).toBe(
    STORE_ID
  );
  expect(server.recoverClosure).toHaveBeenCalledTimes(1);
  expect(screen.getByText(PANEL_LOADING_TEXT)).toBeTruthy();
  expectNothingFoundNeverSaid();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.listClosedExports.mockResolvedValue({ exports: [] });
  window.localStorage.clear();
  assign = vi.fn<(url: string | URL) => void>();
  vi.spyOn(window.location, "assign").mockImplementation(assign);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe.each(READS)(
  "Loja encerrada: an undo in doubt, reading $label",
  (read) => {
    describe.each(IN_DOUBT)(
      "the undo ends with $label",
      ({ error, notice }) => {
        it("an Atualizar that no longer brings the store goes to the Início as reopened", async () => {
          read.server.mockResolvedValueOnce(read.full);
          server.recoverClosure.mockRejectedValue(error);

          mountPage(read.search);
          await pass(0);
          expect(screen.getByText(STATUS_TITLE)).toBeTruthy();

          await undoOnce();
          expect(screen.getByText(notice)).toBeTruthy();
          expect(assign).not.toHaveBeenCalled();

          read.server.mockResolvedValueOnce(read.empty);
          await refresh();

          expectReopenedOnce();
          expect(read.server).toHaveBeenCalledTimes(2);
        });
      }
    );

    it("a refusal whose reread failed leads to the Início on the Atualizar without the store", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.closedStatus.mockRejectedValueOnce(READ_FAILED);
      server.recoverClosure.mockRejectedValue(NOT_RECOVERABLE);

      mountPage(read.search);
      await pass(0);
      await undoOnce();
      expect(screen.getByText(UNDO_NOT_RECOVERABLE_UNKNOWN_TEXT)).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();

      read.server.mockResolvedValueOnce(read.empty);
      await refresh();

      expectReopenedOnce();
      expect(server.closedStatus).toHaveBeenCalledTimes(
        read.server === server.closedStatus ? 3 : 1
      );
    });

    it("an Atualizar that still brings the store keeps the panel, and the doubt is over", async () => {
      read.server.mockResolvedValue(read.full);
      server.recoverClosure.mockRejectedValue(
        new ORPCError("SERVICE_UNAVAILABLE")
      );

      mountPage(read.search);
      await pass(0);
      await undoOnce();

      await refresh();
      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(STATUS_TITLE)).toBeTruthy();
      expectNothingFoundNeverSaid();

      read.server.mockResolvedValue(read.empty);
      await refresh();
      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(PANEL_NOT_FOUND_TEXT)).toBeTruthy();
      expect(server.recoverClosure).toHaveBeenCalledTimes(1);
    });

    it("an Atualizar that fails keeps the doubt, and the next one without the store goes to the Início", async () => {
      read.server.mockResolvedValueOnce(read.full);
      server.recoverClosure.mockRejectedValue(
        new ORPCError("SERVICE_UNAVAILABLE")
      );

      mountPage(read.search);
      await pass(0);
      await undoOnce();

      read.server.mockRejectedValueOnce(READ_FAILED);
      await refresh();
      expect(assign).not.toHaveBeenCalled();
      expect(screen.getByText(STATUS_TITLE)).toBeTruthy();
      expectNothingFoundNeverSaid();

      read.server.mockResolvedValueOnce(read.empty);
      await refresh();

      expectReopenedOnce();
    });

    it("without any doubt the first empty read says today's sentence", async () => {
      read.server.mockResolvedValue(read.empty);

      mountPage(read.search);
      await pass(0);

      expect(screen.getByText(PANEL_NOT_FOUND_TEXT)).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
      expect(server.recoverClosure).not.toHaveBeenCalled();
    });
  }
);

describe("Loja encerrada: an undo in doubt, the account list without that store", () => {
  it("an Atualizar whose list lacks the store goes to the Início", async () => {
    server.listClosed.mockResolvedValueOnce({
      organizations: [STORE],
    });
    server.recoverClosure.mockRejectedValue(
      new ORPCError("SERVICE_UNAVAILABLE")
    );

    mountPage("");
    await pass(0);
    await undoOnce();

    server.listClosed.mockResolvedValueOnce({ organizations: [OTHER_STORE] });
    await refresh();

    expectReopenedOnce();
  });
});
