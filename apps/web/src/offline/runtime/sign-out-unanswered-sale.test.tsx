// @vitest-environment happy-dom
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OrganizationProvider,
  useOrganizationLoad,
} from "../../lib/current-organization";
import { signOfflineLease } from "../../lib/offline-lease-token";
import {
  SALE_ATTEMPT_MAX_AGE_MS,
  writeSaleAttempt,
} from "../../sales/sale-attempt-storage";
import { writeSaleDraft } from "../../sales/sale-draft-storage";
import { createBlankSaleForm } from "../../sales/sale-form-model";
import type { LogoutWorkspace } from "../logout-guard";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { LogoutControl } from "./logout-control";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  inspectLogout: vi.fn(),
  offlineBuild: false,
}));

vi.mock("./enabled", () => ({
  get OFFLINE_RUNTIME_ENABLED() {
    return mocks.offlineBuild;
  },
}));
vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () =>
    mocks.offlineBuild
      ? {
          currentDeviceId: () => null,
          forgetDevice: () => undefined,
          inspectLogout: mocks.inspectLogout,
        }
      : null,
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    organization: {
      listMine: () =>
        Promise.resolve({
          organizations: [
            {
              id: "loja-a",
              name: "Mercearia da Ana",
              role: "owner",
              timezone: "America/Sao_Paulo",
            },
          ],
        }),
    },
  },
}));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: {
    fetch: mocks.fetch,
    isOnline: () => true,
    subscribe: () => () => undefined,
  },
}));

const TITLE = "Sair com uma venda sem confirmação?";
const BODY =
  "A última venda não teve resposta e pode já ter sido registrada. Se sair, confira o Histórico antes de registrar de novo.";
const STAY = "Ficar conectado";
const LEAVE = "Sair mesmo assim";
const QUEUE_TITLE = "Trabalho não enviado";
const ATTEMPT_KEY = "polaris.sale.attempt.v1:loja-a";
const NOW = new Date("2026-12-27T15:00:00.000Z");

function minutesAgo(minutes: number): string {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

function keepAttempt({
  organizationId = "loja-a",
  recordedAt = minutesAgo(1),
  unsettled = true,
} = {}) {
  writeSaleAttempt(
    window.sessionStorage,
    organizationId,
    {
      commandId: "0199c2d0-0000-7000-8000-0000000000c1",
      occurredAt: recordedAt,
      recordedAt,
      signature: "carrinho",
    },
    unsettled
  );
}

async function queueOf(
  commands: number,
  { reachable = false }: { reachable?: boolean } = {}
) {
  const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
  const ids = { organizationId: "loja-a", userId: "usuario-a" };
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      ...ids,
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000),
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt: new Date(NOW.getTime() - 3_600_000),
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  const outbox = new Outbox({
    ...ids,
    deviceId,
    now: () => NOW,
    storage: new MemoryOutboxStorage(),
  });
  for (let n = 1; n <= commands; n += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: commands are queued in order
    await outbox.enqueue({
      ...ids,
      baseVersion: null,
      commandId: `0199c2d0-0000-7000-8000-00000000010${n}`,
      deviceId,
      lease,
      payload: { items: [], occurredAt: NOW.toISOString() },
      type: "sale.confirm",
    });
  }
  const network = { up: reachable };
  const purge = vi.fn(() => Promise.resolve());
  const workspace: LogoutWorkspace = {
    label: "Mercearia da Ana",
    outbox,
    purge,
    trySync: async () => {
      if (!network.up) {
        throw new Error("offline");
      }
      for (;;) {
        // biome-ignore lint/performance/noAwaitInLoops: acknowledged in queue order
        const next = await outbox.next();
        if (!next) {
          return;
        }
        await outbox.markSending(next.commandId);
        await outbox.acknowledge(next.commandId);
      }
    },
  };
  mocks.inspectLogout.mockResolvedValue({
    readable: true,
    workspaces: [workspace],
  });
  return { network, purge };
}

let assign: ReturnType<typeof vi.spyOn>;
const user = () => userEvent.setup();

const signOutButton = () => screen.getByRole("button", { name: "Sair" });
const question = () => screen.findByRole("alertdialog", { name: TITLE });
const signedOut = () => waitFor(() => expect(assign).toHaveBeenCalledWith("/"));

function LoadStatus() {
  return <p data-testid="loja">{useOrganizationLoad().load.status}</p>;
}

/** The store is known only after the list of stores answered. */
async function open() {
  render(
    <OrganizationProvider>
      <LoadStatus />
      <LogoutControl endsWithoutRuntime={!mocks.offlineBuild} />
    </OrganizationProvider>
  );
  await waitFor(() =>
    expect(screen.getByTestId("loja").textContent).toBe("ready")
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.inspectLogout.mockReset();
  mocks.inspectLogout.mockResolvedValue({ readable: true, workspaces: [] });
  mocks.offlineBuild = false;
  window.sessionStorage.clear();
  window.localStorage.clear();
  assign = vi
    .spyOn(window.location, "assign")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Sair com uma venda sem resposta", () => {
  it("pergunta antes, sem encerrar a sessão nem apagar a marca", async () => {
    keepAttempt();
    await open();

    await user().click(signOutButton());

    const dialog = await question();
    expect(dialog.textContent).toContain(BODY);
    expect(screen.getByRole("button", { name: STAY })).toBeTruthy();
    expect(screen.getByRole("button", { name: LEAVE })).toBeTruthy();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(ATTEMPT_KEY)).not.toBeNull();
  });

  it("Ficar conectado fecha, devolve o foco ao Sair e não muda nada", async () => {
    keepAttempt();
    const before = window.sessionStorage.getItem(ATTEMPT_KEY);
    await open();
    await user().click(signOutButton());
    await question();

    await user().click(screen.getByRole("button", { name: STAY }));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(signOutButton());
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(ATTEMPT_KEY)).toBe(before);
  });

  it("Sair mesmo assim sai como sempre e apaga a marca", async () => {
    keepAttempt();
    await open();
    await user().click(signOutButton());
    await question();

    await user().click(screen.getByRole("button", { name: LEAVE }));

    await signedOut();
    expect(mocks.fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.anything()
    );
    expect(window.sessionStorage.getItem(ATTEMPT_KEY)).toBeNull();
  });

  it("pergunta também depois dos 30 minutos enquanto o carrinho dela está guardado", async () => {
    const startedAt = new Date(NOW.getTime() - SALE_ATTEMPT_MAX_AGE_MS * 3);
    writeSaleDraft(window.sessionStorage, "loja-a", {
      form: createBlankSaleForm(() => "linha-1"),
      startedAt: startedAt.toISOString(),
      updatedAt: startedAt.toISOString(),
    });
    keepAttempt({ recordedAt: minutesAgo(80) });
    await open();

    await user().click(signOutButton());

    expect(await question()).toBeTruthy();
    expect(window.sessionStorage.getItem(ATTEMPT_KEY)).not.toBeNull();
  });
});

describe("o dia do carrinho é o da loja", () => {
  it("às 23h30 em São Paulo o carrinho do mesmo dia ainda segura a venda", async () => {
    // the device is on UTC, where it is already the next day: by its zone the cart would read as expired
    vi.stubEnv("TZ", "UTC");
    vi.setSystemTime(new Date("2026-12-28T02:30:00.000Z"));
    writeSaleDraft(window.sessionStorage, "loja-a", {
      form: createBlankSaleForm(() => "linha-1"),
      startedAt: "2026-12-27T15:00:00.000Z",
      updatedAt: "2026-12-27T15:00:00.000Z",
    });
    keepAttempt({ recordedAt: "2026-12-27T15:01:00.000Z" });
    await open();

    await user().click(signOutButton());

    expect(await question()).toBeTruthy();
  });
});

describe("Sair num toque", () => {
  it.each([
    ["sem venda enviada", () => undefined],
    ["com a venda já respondida", () => keepAttempt({ unsettled: false })],
    [
      "com a venda sem resposta já vencida",
      () => keepAttempt({ recordedAt: minutesAgo(31) }),
    ],
    [
      "com a venda sem resposta de outra loja",
      () => keepAttempt({ organizationId: "loja-b" }),
    ],
  ])("sai direto %s", async (_case, arrange) => {
    arrange();
    await open();

    await user().click(signOutButton());

    await signedOut();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("sai mesmo quando a leitura das marcas falha", async () => {
    keepAttempt();
    await open();
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("bloqueado");
      },
      key: () => null,
      length: 0,
      removeItem: () => undefined,
      setItem: () => undefined,
    });

    await user().click(signOutButton());

    await signedOut();
  });
});

describe("Sair com uso offline", () => {
  beforeEach(() => {
    mocks.offlineBuild = true;
  });

  it("com a fila vazia, pergunta antes de limpar o aparelho", async () => {
    keepAttempt();
    const { purge } = await queueOf(0);
    await open();

    await user().click(signOutButton());
    await question();
    await user().click(screen.getByRole("button", { name: STAY }));

    expect(purge).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("Sair mesmo assim limpa o aparelho e sai", async () => {
    keepAttempt();
    const { purge } = await queueOf(0);
    await open();
    await user().click(signOutButton());
    await question();

    await user().click(screen.getByRole("button", { name: LEAVE }));

    await signedOut();
    expect(purge).toHaveBeenCalledWith({ discardPending: false });
  });

  it("com trabalho que não dá para enviar, mostra só o diálogo da fila", async () => {
    keepAttempt();
    await queueOf(1);
    await open();

    await user().click(signOutButton());

    await screen.findByRole("alertdialog", { name: QUEUE_TITLE });
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("quando a fila é enviada ao sair, ainda pergunta pela venda sem resposta", async () => {
    keepAttempt();
    const { purge } = await queueOf(1, { reachable: true });
    await open();

    await user().click(signOutButton());

    await question();
    expect(purge).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("Tentar enviar novamente troca o diálogo da fila pela pergunta", async () => {
    keepAttempt();
    const { network, purge } = await queueOf(1);
    await open();
    await user().click(signOutButton());
    await screen.findByRole("alertdialog", { name: QUEUE_TITLE });

    network.up = true;
    await user().click(
      screen.getByRole("button", { name: "Tentar enviar novamente" })
    );

    await question();
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    expect(purge).not.toHaveBeenCalled();
  });

  it("depois de Sair mesmo assim, Ficar conectado já não responde", async () => {
    keepAttempt();
    await queueOf(0);
    await open();
    await user().click(signOutButton());
    await question();
    mocks.inspectLogout.mockReturnValue(new Promise(() => undefined));

    await user().click(screen.getByRole("button", { name: LEAVE }));

    expect(
      screen.getByRole("button", { name: STAY }).hasAttribute("disabled")
    ).toBe(true);
  });

  it("se a fila já não dá para ler, diz e devolve os botões", async () => {
    keepAttempt();
    await queueOf(0);
    await open();
    await user().click(signOutButton());
    await question();
    mocks.inspectLogout.mockResolvedValue({ readable: false, workspaces: [] });

    await user().click(screen.getByRole("button", { name: LEAVE }));

    await screen.findByRole("alert");
    expect(
      screen.getByRole("button", { name: STAY }).hasAttribute("disabled")
    ).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("Sair mesmo assim confere a fila outra vez", async () => {
    keepAttempt();
    await queueOf(0);
    await open();
    await user().click(signOutButton());
    await question();
    const { purge } = await queueOf(1);

    await user().click(screen.getByRole("button", { name: LEAVE }));

    await screen.findByRole("alertdialog", { name: QUEUE_TITLE });
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    expect(purge).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
