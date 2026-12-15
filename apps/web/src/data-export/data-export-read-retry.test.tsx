// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { readErrorMessage } from "../lib/rpc-error";
import { listRefusal } from "./data-export-model";
import { DataExportPage } from "./data-export-page";

const server = vi.hoisted(() => ({
  emailPreference: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    account: { emailPreference: server.emailPreference, setTips: vi.fn() },
    dataExport: { list: server.list, request: vi.fn() },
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
vi.mock("../organization/close-store-section", () => ({
  CloseStoreSection: () => null,
}));

const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const READY = {
  errorCode: null,
  expiresAt: "2026-12-16T14:40:00.000Z",
  files: [{ name: "dados.json", ordinal: 1, sizeBytes: 820_400 }],
  formats: ["json"],
  id: "0199c2d0-0000-7000-8000-0000000000aa",
  requestedAt: "2026-12-15T14:10:00.000Z",
  status: "ready",
};
const PREFERENCE = { sent: 2, tips: true };
const TIPS_SWITCH = { name: "Dicas para começar" };

const REFUSAL = new ORPCError("FORBIDDEN");
const COPY_FILE = /dados\.json/;
const PASSING = new ORPCError("SERVICE_UNAVAILABLE");
const passing = () => PASSING;
const listError = (error: unknown) => listRefusal(error);
const preferenceError = (error: unknown) =>
  withoutRetryAsk(readErrorMessage(error, "as preferências de e-mail"));

function mountPage() {
  return render(
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={ORGANIZATION}
    >
      <DataExportPage />
    </StaticOrganizationProvider>
  );
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const alerts = () => screen.queryAllByRole("alert");
const alertsText = () =>
  alerts()
    .map((alert) => alert.textContent)
    .join(" ");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  server.list.mockReset();
  server.emailPreference.mockReset();
  server.list.mockResolvedValue({ exports: [READY] });
  server.emailPreference.mockResolvedValue(PREFERENCE);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Seus dados: the list of copies is read again after a passing failure", () => {
  it("shows the copy on the second answer and never an error", async () => {
    server.list.mockReset();
    server.list
      .mockRejectedValueOnce(passing())
      .mockResolvedValue({ exports: [READY] });

    mountPage();
    await pass(0);
    expect(server.list).toHaveBeenCalledTimes(1);
    expect(alerts()).toEqual([]);

    await pass(2000);
    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(COPY_FILE).length).toBeGreaterThan(0);
    expect(screen.queryByText(listError(PASSING))).toBeNull();
  });

  it("three failures in a row show today's error after exactly three calls", async () => {
    server.list.mockReset();
    server.list.mockRejectedValue(passing());

    mountPage();
    await pass(0);
    await pass(2000);
    await pass(5000);

    expect(server.list).toHaveBeenCalledTimes(3);
    expect(screen.getByText(listError(PASSING))).toBeTruthy();
    await pass(20_000);
    expect(server.list).toHaveBeenCalledTimes(3);
  });

  it("a refusal is one call and the error at once", async () => {
    server.list.mockReset();
    server.list.mockRejectedValue(REFUSAL);

    mountPage();
    await pass(0);

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText(listError(REFUSAL))).toBeTruthy();
    await pass(20_000);
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen during the wait makes no further call", async () => {
    server.list.mockReset();
    server.list.mockRejectedValue(passing());

    const view = mountPage();
    await pass(0);
    expect(server.list).toHaveBeenCalledTimes(1);

    view.unmount();
    await pass(20_000);
    expect(server.list).toHaveBeenCalledTimes(1);
  });
});

describe("Seus dados: the e-mail preference is read again after a passing failure", () => {
  it("draws the switch on the second answer and never an error", async () => {
    server.emailPreference.mockReset();
    server.emailPreference
      .mockRejectedValueOnce(passing())
      .mockResolvedValue(PREFERENCE);

    mountPage();
    await pass(0);
    expect(server.emailPreference).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("switch", TIPS_SWITCH)).toBeNull();

    await pass(2000);
    expect(server.emailPreference).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("switch", TIPS_SWITCH)).toBeTruthy();
    expect(screen.queryByText(preferenceError(PASSING))).toBeNull();
  });

  it("three failures in a row show today's error after exactly three calls", async () => {
    server.emailPreference.mockReset();
    server.emailPreference.mockRejectedValue(passing());

    mountPage();
    await pass(0);
    await pass(2000);
    await pass(5000);

    expect(server.emailPreference).toHaveBeenCalledTimes(3);
    expect(alertsText()).toContain(preferenceError(PASSING));
    await pass(20_000);
    expect(server.emailPreference).toHaveBeenCalledTimes(3);
  });

  it("a refusal is one call and the error at once", async () => {
    server.emailPreference.mockReset();
    server.emailPreference.mockRejectedValue(REFUSAL);

    mountPage();
    await pass(0);

    expect(server.emailPreference).toHaveBeenCalledTimes(1);
    expect(alertsText()).toContain(preferenceError(REFUSAL));
    await pass(20_000);
    expect(server.emailPreference).toHaveBeenCalledTimes(1);
  });

  it("leaving the screen during the wait makes no further call", async () => {
    server.emailPreference.mockReset();
    server.emailPreference.mockRejectedValue(passing());

    const view = mountPage();
    await pass(0);
    expect(server.emailPreference).toHaveBeenCalledTimes(1);

    view.unmount();
    await pass(20_000);
    expect(server.emailPreference).toHaveBeenCalledTimes(1);
  });
});
