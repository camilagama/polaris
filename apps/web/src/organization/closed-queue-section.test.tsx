// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoSessionForDiscardError } from "../offline/runtime/offline-runtime";
import { ClosedQueueSection } from "./closed-queue-section";
import {
  type ClosedQueue,
  DISCARD_BUTTON,
  DISCARD_CONFIRM,
  DISCARD_NO_SESSION_TEXT,
  DISCARD_UNREAD_TEXT,
  emptyKinds,
  leftText,
} from "./closed-queue-model";
import type { ClosedStore } from "./closed-store-model";

const device = vi.hoisted(() => {
  const discard = vi.fn();
  return {
    discard,
    read: vi.fn(),
    runtime: {
      discardClosedQueue: discard,
      logoutWorkspaces: () => Promise.resolve([]),
    },
  };
});

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.runtime,
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-device-queue", () => ({
  readClosedQueueOnDisk: device.read,
}));

const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2026-12-20T15:00:00.000Z",
  deletionDate: "2026-12-27",
  exportOpenUntil: "2026-12-27T15:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  phase: "closed",
  recoverUntil: "2026-12-06T15:00:00.000Z",
  renewal: null,
  requestedAt: "2026-11-20T15:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

const queueOf = (pending: number): ClosedQueue => ({
  counts: { pending, rejected: 0, sending: 0 },
  kind: "counted",
  kinds: { ...emptyKinds(), sales: pending },
});

async function discardEverything() {
  render(<ClosedQueueSection store={STORE} />);
  await userEvent.click(
    await screen.findByRole("button", { name: DISCARD_BUTTON })
  );
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    within(dialog).getByRole("button", { name: DISCARD_CONFIRM })
  );
}

function expectErrorAlert(alert: HTMLElement, text: string) {
  expect(alert.getAttribute("data-slot")).toBe("alert");
  expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
  expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  const description = alert.querySelector('[data-slot="alert-description"]');
  expect(description?.textContent).toBe(text);
  expect(description?.className).toContain("[overflow-wrap:anywhere]");
}

beforeEach(() => {
  device.discard.mockReset();
  device.read.mockReset();
});

afterEach(cleanup);

describe("o aviso de falha do descarte da fila da Loja encerrada", () => {
  it("sem conta confirmada: aviso de erro com o círculo e a frase de que nada foi apagado", async () => {
    device.read.mockResolvedValue(queueOf(2));
    device.discard.mockRejectedValue(new NoSessionForDiscardError());
    await discardEverything();
    const alert = await screen.findByRole("alert");
    expectErrorAlert(alert, DISCARD_NO_SESSION_TEXT);
  });

  it("restaram operações: aviso de erro com o círculo e a contagem do que ficou", async () => {
    device.read.mockResolvedValue(queueOf(2));
    device.discard.mockResolvedValue(undefined);
    await discardEverything();
    const alert = await screen.findByRole("alert");
    expectErrorAlert(alert, leftText(2));
  });

  it("a fila que não deu para reler depois do descarte: aviso de erro com o círculo, a frase e o Tentar novamente", async () => {
    device.read
      .mockResolvedValueOnce(queueOf(2))
      .mockResolvedValue({ kind: "unreadable" });
    device.discard.mockResolvedValue(undefined);
    await discardEverything();
    const alert = await screen.findByRole("alert");
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
    const description = alert.querySelector('[data-slot="alert-description"]');
    expect(description?.textContent).toContain(DISCARD_UNREAD_TEXT);
    expect(
      within(alert).getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("a fila lida com sucesso não traz aviso de erro", async () => {
    device.read.mockResolvedValue(queueOf(2));
    render(<ClosedQueueSection store={STORE} />);
    await screen.findByRole("button", { name: DISCARD_BUTTON });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
