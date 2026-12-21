// @vitest-environment happy-dom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER = "0199c2d0-0000-7000-8000-00000000a002";
const COPY_KEYS = [
  `polaris.offline.stockSettings.${ORG}`,
  `polaris.offline.stockSettings.${OTHER}`,
];

const mocks = vi.hoisted(() => ({
  assign: vi.fn(),
  closedStatus: vi.fn(),
  listMine: vi.fn(),
}));

vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closedStatus: (input: unknown) => mocks.closedStatus(input),
      listMine: () => mocks.listMine(),
    },
  },
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => null,
}));

function keepStockCopies() {
  localStorage.setItem(COPY_KEYS[0] ?? "", '{"lowStockThreshold":3}');
  localStorage.setItem(COPY_KEYS[1] ?? "", '{"lowStockThreshold":null}');
}

const stockKeys = () =>
  Object.keys(localStorage).filter((key) =>
    key.startsWith("polaris.offline.stockSettings.")
  );

beforeEach(() => {
  localStorage.clear();
  mocks.closedStatus.mockReset().mockReturnValue(new Promise(() => undefined));
  mocks.listMine.mockReset();
  keepStockCopies();
});

afterEach(() => {
  cleanup();
  vi.resetModules();
  localStorage.clear();
});

describe("a cópia do limite de estoque baixo some onde a sessão acaba", () => {
  it("antes de sair, as duas cópias estão no aparelho", () => {
    expect(stockKeys().sort()).toEqual([...COPY_KEYS].sort());
  });

  it("ao sair, a cópia de toda loja é apagada", async () => {
    const leave = await import("./leave-browser");

    leave.clearSessionCaches();

    expect(stockKeys()).toEqual([]);
  });

  it("a recusa UNAUTHORIZED de qualquer chamada (endSessionHere) apaga a cópia", async () => {
    const ended = await import("./session-ended");

    ended.endSessionHere();

    expect(stockKeys()).toEqual([]);
  });

  it("a recusa UNAUTHORIZED da lista de lojas apaga a cópia", async () => {
    mocks.listMine.mockRejectedValue({ code: "UNAUTHORIZED" });
    const { OrganizationProvider } = await import(
      "../../lib/current-organization"
    );

    render(
      <OrganizationProvider>
        <p>filho</p>
      </OrganizationProvider>
    );

    await waitFor(() => expect(stockKeys()).toEqual([]));
  });

  it("a loja encerrada apaga a cópia ao abrir o aviso", async () => {
    const { ClosedStoreNotice } = await import(
      "../../app-shell/closed-store-notice"
    );

    render(<ClosedStoreNotice organizationId={ORG} />);

    expect(stockKeys()).toEqual([]);
  });
});
