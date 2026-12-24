// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../../lib/current-organization";
import type { NamespaceKey } from "../namespace";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";

const discard = vi.hoisted(() => vi.fn());

vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("./logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: false,
    message: null,
    start: () => undefined,
  }),
}));
vi.mock("../attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../attention")>()),
  discardAttentionItem: discard,
}));

import { AttentionPage } from "./attention-page";
import { RuntimeContext } from "./runtime-context";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const OTHER_ORG = uuid(4);
const NAMESPACE = uuid(3) as NamespaceKey;
const NOW = new Date("2026-11-11T15:00:00.000Z");
const READING = "Conferindo as pendências…";
const READ_FAILED = "Não foi possível ler as pendências deste aparelho.";
const DISCARD_BUTTON = /^Descartar/;

const refused: OutboxCommand = {
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500),
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: ORG,
  payload: {},
  rejection: {
    at: "2026-11-10T21:00:00.000Z",
    code: "insufficient_stock",
  },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
};

const read = vi.fn();
const outbox = { snapshot: read } as unknown as Outbox;
const snapshot = {
  counts: { pending: 0, rejected: 1, sending: 0 },
  online: true,
  phase: "ready",
  reason: null,
};
const runtime = {
  context: () => ({ lease: "lease", outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: () => () => undefined,
  syncNow: () => Promise.resolve(),
};

function tree(organizationId: string) {
  return (
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: organizationId,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: "America/Sao_Paulo",
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
}

const cards = () => document.querySelectorAll("li[data-cause]");

const settle = () =>
  act(async () => {
    await Array.from({ length: 10 }).reduce<Promise<void>>(
      (turns) => turns.then(() => undefined),
      Promise.resolve()
    );
  });

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  read.mockReset();
  discard.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Pendências: trocar de loja com a tela aberta", () => {
  it("a falha de leitura de uma loja não aparece na outra enquanto ela é lida", async () => {
    read
      .mockRejectedValueOnce(new Error("indexeddb"))
      .mockReturnValue(new Promise(() => undefined));
    const view = render(tree(ORG));
    await screen.findByText(READ_FAILED);

    view.rerender(tree(OTHER_ORG));
    await settle();

    expect(screen.queryByText(READ_FAILED)).toBeNull();
    expect(screen.getByText(READING)).toBeTruthy();
  });

  it("o descarte que termina depois da troca não apaga a lista da loja nova", async () => {
    read.mockResolvedValue({ commands: [refused] });
    let finish: () => void = () => undefined;
    discard.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const view = render(tree(ORG));
    await waitFor(() => expect(cards()).toHaveLength(1));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: DISCARD_BUTTON }));
    await user.click(
      await screen.findByRole("button", { name: "Confirmar descarte" })
    );
    view.rerender(tree(OTHER_ORG));
    await waitFor(() => expect(cards()).toHaveLength(1));

    finish();
    await settle();

    expect(screen.queryByText(READING)).toBeNull();
    expect(cards()).toHaveLength(1);
  });
});
