// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ClosedStore,
  DEVICE_CLOSED_LINK,
  deviceClosedText,
} from "../organization/closed-store-model";
import { ClosedStoreNotice } from "./closed-store-notice";

const mocks = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  runtime: {
    dropClosedCopy: vi.fn(),
    getSnapshot: vi.fn(),
  },
  state: { runtime: null as unknown },
}));

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => mocks.state.runtime,
  useRuntimeSnapshot: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closedStatus: (input: unknown) => mocks.closedStatus(input),
    },
  },
}));

const store: ClosedStore = {
  canRecover: true,
  deletableFrom: "2027-01-10T12:00:00.000Z",
  deletionDate: "2027-01-10T12:00:00.000Z",
  exportOpenUntil: "2027-01-10T12:00:00.000Z",
  id: "org-1",
  name: "Loja org-1",
  phase: "closed",
  recoverUntil: "2026-12-20T12:00:00.000Z",
  renewal: null,
  requestedAt: "2026-11-20T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const paragraph = () => screen.getByRole("alert").querySelector("p");

beforeEach(() => {
  window.localStorage.clear();
  mocks.state.runtime = null;
  mocks.closedStatus.mockReset().mockReturnValue(new Promise(() => undefined));
  mocks.runtime.dropClosedCopy
    .mockReset()
    .mockReturnValue(new Promise(() => undefined));
  mocks.runtime.getSnapshot
    .mockReset()
    .mockReturnValue({ organizationClosed: true, reason: "x" });
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("ClosedStoreNotice: o foco", () => {
  it("quem está escrevendo num campo de várias linhas continua nele", () => {
    const field = document.createElement("textarea");
    document.body.append(field);
    field.focus();

    render(<ClosedStoreNotice organizationId="org-1" />);

    expect(document.activeElement).toBe(field);
  });

  it("quem já foi ao link continua nele quando o aviso se atualiza", async () => {
    mocks.state.runtime = mocks.runtime;
    const drop = deferred<void>();
    mocks.runtime.dropClosedCopy.mockReturnValue(drop.promise);
    mocks.closedStatus.mockResolvedValue({ organization: store });
    const user = userEvent.setup();
    render(<ClosedStoreNotice organizationId="org-1" />);
    const link = await screen.findByRole("link", { name: DEVICE_CLOSED_LINK });
    await user.tab();
    expect(document.activeElement).toBe(link);

    await act(async () => {
      drop.resolve();
      await drop.promise;
    });

    expect(paragraph()?.textContent).toBe(deviceClosedText(store, true, null));
    expect(document.activeElement).toBe(link);
  });

  it("o botão de fora que a pessoa focou não perde o foco quando a data chega", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    const status = deferred<{ organization: ClosedStore }>();
    mocks.closedStatus.mockReturnValue(status.promise);
    render(<ClosedStoreNotice organizationId="org-1" />);
    outside.focus();

    await act(async () => {
      status.resolve({ organization: store });
      await status.promise;
    });

    expect(paragraph()?.textContent).toBe(deviceClosedText(store, true, null));
    expect(document.activeElement).toBe(outside);
  });
});
