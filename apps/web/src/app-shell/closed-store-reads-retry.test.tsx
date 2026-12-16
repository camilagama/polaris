// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closedStorePath } from "../lib/closed-store-path";
import { deviceClosedText } from "../organization/closed-store-model";

const reads = vi.hoisted(() => ({
  closedStatus: vi.fn(),
  listClosed: vi.fn(),
  pauses: [] as Array<() => void>,
  released: 0,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closedStatus: (input: unknown, options: unknown) =>
        reads.closedStatus(input, options),
      listClosed: (input: unknown, options: unknown) =>
        reads.listClosed(input, options),
    },
  },
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => null,
}));
vi.mock("../lib/read-with-retry", async () => {
  const actual = await vi.importActual<typeof import("../lib/read-with-retry")>(
    "../lib/read-with-retry"
  );
  return {
    ...actual,
    readWithRetry: <T,>(
      read: (signal: AbortSignal) => Promise<T>,
      options: Parameters<typeof actual.readWithRetry>[1]
    ) =>
      actual.readWithRetry(read, {
        ...options,
        isOnline: () => true,
        mayRetry: () => true,
        wait: () =>
          new Promise<void>((resolve) => {
            reads.pauses.push(resolve);
          }),
      }),
  };
});

import { ClosedStoreNotice } from "./closed-store-notice";
import { FirstAccess } from "./first-access";

const unavailable = () => new ORPCError("SERVICE_UNAVAILABLE");
const refused = () => new ORPCError("FORBIDDEN");

const azul = { id: "org-a", name: "Loja Azul", phase: "closed" };
const store = {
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

const replace = vi.fn<(url: string | URL) => void>();

const eventLoopTurn = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

async function endWait() {
  await waitFor(() =>
    expect(reads.pauses.length).toBeGreaterThan(reads.released)
  );
  const resolve = reads.pauses[reads.released];
  reads.released += 1;
  await act(async () => {
    resolve?.();
    await eventLoopTurn();
  });
}

const settle = () => act(eventLoopTurn);

const renderFirstAccess = () =>
  render(
    <FirstAccess>
      <p>formulário</p>
    </FirstAccess>
  );

const paragraph = () =>
  document.querySelector('[role="alert"] p')?.textContent ?? null;
const link = () => document.querySelector('[role="alert"] a');

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
  reads.closedStatus.mockReset();
  reads.listClosed.mockReset();
  reads.pauses.length = 0;
  reads.released = 0;
  replace.mockReset();
  vi.spyOn(window.location, "replace").mockImplementation(replace);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("FirstAccess: a leitura das lojas encerradas tenta de novo", () => {
  it("a 1ª leitura falha de forma passageira e a 2ª responde: vai ao painel da loja encerrada, não à criação", async () => {
    reads.listClosed
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValueOnce({ organizations: [azul] });
    renderFirstAccess();

    await endWait();

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        closedStorePath({ storeId: "org-a" })
      )
    );
    expect(reads.listClosed).toHaveBeenCalledTimes(2);
    expect(reads.listClosed.mock.calls[0]?.[1]).toEqual({
      signal: expect.any(AbortSignal),
    });
    expect(screen.queryByText("formulário")).toBeNull();
  });

  it("três falhas passageiras: depois de exatamente três chamadas mostra o formulário", async () => {
    reads.listClosed.mockRejectedValue(unavailable());
    renderFirstAccess();

    await endWait();
    await endWait();

    expect(await screen.findByText("formulário")).toBeTruthy();
    expect(reads.listClosed).toHaveBeenCalledTimes(3);
    expect(reads.pauses).toHaveLength(2);
    expect(replace).not.toHaveBeenCalled();
  });

  it("a recusa definitiva faz uma chamada só e mostra o formulário", async () => {
    reads.listClosed.mockRejectedValue(refused());
    renderFirstAccess();

    expect(await screen.findByText("formulário")).toBeTruthy();
    expect(reads.listClosed).toHaveBeenCalledTimes(1);
    expect(reads.pauses).toHaveLength(0);
  });

  it("sair durante a espera não faz chamada a mais", async () => {
    reads.listClosed.mockRejectedValue(unavailable());
    const view = renderFirstAccess();
    await waitFor(() => expect(reads.pauses).toHaveLength(1));

    view.unmount();
    await endWait();
    await settle();

    expect(reads.listClosed).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("ClosedStoreNotice: a leitura da loja encerrada tenta de novo", () => {
  it("a 1ª leitura falha de forma passageira e a 2ª responde: o aviso traz a data e o link da loja", async () => {
    reads.closedStatus
      .mockRejectedValueOnce(unavailable())
      .mockResolvedValueOnce({ organization: store });
    render(<ClosedStoreNotice organizationId="org-1" />);

    await endWait();

    await waitFor(() =>
      expect(link()?.getAttribute("href")).toBe(
        closedStorePath({ storeId: "org-1" })
      )
    );
    expect(reads.closedStatus).toHaveBeenCalledTimes(2);
    expect(reads.closedStatus.mock.calls[0]?.[1]).toEqual({
      signal: expect.any(AbortSignal),
    });
  });

  it("três falhas passageiras: o aviso fica sem data e sem link, depois de exatamente três chamadas", async () => {
    reads.closedStatus.mockRejectedValue(unavailable());
    render(<ClosedStoreNotice organizationId="org-1" />);

    await endWait();
    await endWait();
    await settle();

    expect(reads.closedStatus).toHaveBeenCalledTimes(3);
    expect(reads.pauses).toHaveLength(2);
    expect(paragraph()).toBe(deviceClosedText(null, true, null));
    expect(link()).toBeNull();
  });

  it("a recusa definitiva faz uma chamada só", async () => {
    reads.closedStatus.mockRejectedValue(refused());
    render(<ClosedStoreNotice organizationId="org-1" />);
    await settle();

    expect(reads.closedStatus).toHaveBeenCalledTimes(1);
    expect(reads.pauses).toHaveLength(0);
    expect(link()).toBeNull();
  });

  it("sair durante a espera não faz chamada a mais", async () => {
    reads.closedStatus.mockRejectedValue(unavailable());
    const view = render(<ClosedStoreNotice organizationId="org-1" />);
    await waitFor(() => expect(reads.pauses).toHaveLength(1));

    view.unmount();
    await endWait();
    await settle();

    expect(reads.closedStatus).toHaveBeenCalledTimes(1);
  });
});
