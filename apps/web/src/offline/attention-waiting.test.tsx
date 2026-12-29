// @vitest-environment happy-dom
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import CheckIcon from "lucide-react/dist/esm/icons/check";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HELP_HREF } from "../app-shell/navigation-model";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { signOfflineLease } from "../lib/offline-lease-token";
import type { NamespaceKey } from "./namespace";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: vi.fn() } },
}));
vi.mock("./runtime/logout-control", () => ({
  LogoutNotices: () => null,
  useLogout: () => ({
    blocked: null,
    busy: false,
    message: null,
    start: () => undefined,
  }),
}));

import { AttentionPage } from "./runtime/attention-page";
import type { RuntimeSnapshot } from "./runtime/offline-runtime";
import { RuntimeContext } from "./runtime/runtime-context";
import { syncStatusLabel } from "./runtime/sync-status";

const NOW = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const ORG = uuid(2);
const DEVICE = uuid(1);
const USER = "user-1";
const NAMESPACE = uuid(3) as NamespaceKey;

const WAITING_TITLE = "Ainda falta enviar.";
const ONE_WAITING =
  "1 alteração guardada neste aparelho ainda espera o envio. Nada foi recusado.";
const TWO_WAITING =
  "2 alterações guardadas neste aparelho ainda esperam o envio. Nada foi recusado.";
const EMPTY_TITLE = "Nenhuma pendência de envio.";
const EMPTY_SUPPORT = "Tudo o que foi feito sem conexão foi aceito.";
const UNLISTED_TITLE = "Uma alteração foi recusada.";
const UNLISTED_SUPPORT =
  "Esta tela não consegue mostrar qual. Ela continua guardada neste aparelho, e o envio fica parado enquanto ela estiver aqui. Fale com o suporte antes de sair da conta.";
const ACCEPTED = /foi aceito/;
const NOTHING_REFUSED = /Nada foi recusado/;

const salePayload = {
  items: [{ quantity: 1, variantId: uuid(10) }],
  payments: [{ method: "pix" }],
};

let outbox: Outbox;
let lease: string;
let counter = 0;
let snapshot: RuntimeSnapshot;
const listeners = new Set<() => void>();

async function queueSnapshot(): Promise<RuntimeSnapshot> {
  const { pending, rejected, sending } = await outbox.snapshot();
  return {
    bootstrapped: false,
    counts: { pending, rejected, sending },
    dataVersion: 0,
    expiredWhileOpen: false,
    lastSyncAt: null,
    leaseExpiresAt: null,
    legalAcceptanceRequired: false,
    online: false,
    organizationClosed: false,
    phase: "ready",
    reason: null,
    renewalRefused: false,
    sessionRefused: false,
    syncing: false,
  } as RuntimeSnapshot;
}

function enqueue(type: string, payload: object = {}) {
  counter += 1;
  return outbox.enqueue({
    baseVersion: null,
    commandId: uuid(100 + counter),
    deviceId: DEVICE,
    lease,
    organizationId: ORG,
    payload: payload as never,
    type,
  });
}

async function refuse(commandId: string, code = "insufficient_stock") {
  await outbox.markSending(commandId);
  await outbox.reject(commandId, code);
}

async function accept(commandId: string) {
  await outbox.markSending(commandId);
  await outbox.acknowledge(commandId);
}

const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: lets the queued reads of the outbox answer
      await Promise.resolve();
    }
  });

/** What the runtime does when the queue changes: new figures, and the listeners told. */
async function queueChanged() {
  const next = await queueSnapshot();
  act(() => {
    snapshot = next;
    for (const listener of listeners) {
      listener();
    }
  });
  await settle();
}

const runtime = {
  context: () => ({ lease, outbox }),
  getSnapshot: () => snapshot,
  namespaceKey: () => NAMESPACE,
  refreshCounts: () => Promise.resolve(),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  syncNow: () => Promise.resolve(),
};

async function mount() {
  snapshot = await queueSnapshot();
  render(
    <RuntimeContext.Provider value={runtime as never}>
      <StaticOrganizationProvider
        organization={{
          id: ORG,
          name: "Loja do teste",
          role: "owner" as const,
          timezone: "America/Sao_Paulo",
        }}
      >
        <AttentionPage />
      </StaticOrganizationProvider>
    </RuntimeContext.Provider>
  );
  await screen.findByRole("heading", { level: 1, name: "Pendências" });
  await settle();
}

const card = () => screen.getByRole("status");
const markupOf = (Icon: typeof CheckIcon) => {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(<Icon />);
  return holder.firstElementChild?.innerHTML;
};
const cardIcon = () => card().querySelector("svg")?.innerHTML;

function expectWaiting(support: string) {
  expect(within(card()).getByText(WAITING_TITLE)).toBeTruthy();
  expect(within(card()).getByText(support)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(ACCEPTED);
  expect(screen.queryByText(EMPTY_TITLE)).toBeNull();
  expect(cardIcon()).toBe(markupOf(RefreshCwIcon));
}

function expectAllAccepted() {
  expect(within(card()).getByText(EMPTY_TITLE)).toBeTruthy();
  expect(within(card()).getByText(EMPTY_SUPPORT)).toBeTruthy();
  expect(screen.queryByText(WAITING_TITLE)).toBeNull();
  expect(cardIcon()).toBe(markupOf(CheckIcon));
}

beforeEach(async () => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  listeners.clear();
  counter = 0;
  lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create", "inventory:adjust"],
      deviceId: DEVICE,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000),
      grantId: uuid(900),
      issuedAt: new Date(NOW.getTime() - 3_600_000),
      organizationId: ORG,
      userId: USER,
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  outbox = new Outbox({
    deviceId: DEVICE,
    now: () => NOW,
    organizationId: ORG,
    storage: new MemoryOutboxStorage(),
    userId: USER,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function expectUnlistedRefusal() {
  const region = within(card());
  expect(region.getByText(UNLISTED_TITLE)).toBeTruthy();
  expect(region.getByText(UNLISTED_SUPPORT)).toBeTruthy();
  expect(
    region.getByRole("link", { name: "Ajuda e contato" }).getAttribute("href")
  ).toBe(HELP_HREF);
  expect(region.getAllByRole("link")).toHaveLength(1);
  expect(region.queryByRole("button")).toBeNull();
  expect(cardIcon()).toBe(markupOf(TriangleAlertIcon));
  expect(screen.queryByText(WAITING_TITLE)).toBeNull();
  expect(screen.queryByText(EMPTY_TITLE)).toBeNull();
  expect(document.body.textContent).not.toMatch(NOTHING_REFUSED);
  expect(document.body.textContent).not.toMatch(ACCEPTED);
}

describe("Pendências with something still to be sent and nothing refused", () => {
  it.each([
    "sale.confirm",
    "customer.create",
    "customer.update",
    "product.create",
    "stock.receive",
    "stock.write_off",
    "stock.count",
  ])("does not say a waiting %s was accepted", async (type) => {
    await enqueue(type);
    await mount();

    expectWaiting(ONE_WAITING);
  });

  it("counts what waits and what is being sent, as the chip of the header does", async () => {
    const first = await enqueue("sale.confirm", salePayload);
    await enqueue("customer.create");
    await outbox.markSending(first.commandId);
    await mount();

    expectWaiting(TWO_WAITING);
    expect(syncStatusLabel(snapshot).short).toBe("Offline · 2");
  });

  it("follows the queue to the end without taking the focus from where it is", async () => {
    const first = await enqueue("sale.confirm", salePayload);
    const second = await enqueue("sale.confirm", salePayload);
    await mount();
    const help = screen.getByRole("button", { name: "Sobre Pendências" });
    help.focus();
    expectWaiting(TWO_WAITING);

    await accept(first.commandId);
    await queueChanged();
    expectWaiting(ONE_WAITING);
    expect(document.activeElement).toBe(help);

    await accept(second.commandId);
    await queueChanged();
    expectAllAccepted();
    expect(document.activeElement).toBe(help);
  });
});

describe("Pendências with nothing left to send, or with a refusal", () => {
  it("says everything was accepted only with an empty queue", async () => {
    await mount();

    expectAllAccepted();
  });

  it("keeps the list of the refused and what is behind it", async () => {
    const refused = await enqueue("sale.confirm", salePayload);
    await enqueue("sale.confirm", salePayload);
    await refuse(refused.commandId);
    await mount();

    expect(
      screen.getByText("1 registro recusado · 1 na fila atrás dele")
    ).toBeTruthy();
    expect(screen.queryByText(WAITING_TITLE)).toBeNull();
    expect(document.body.textContent).not.toMatch(NOTHING_REFUSED);
    expect(document.body.textContent).not.toMatch(ACCEPTED);
  });

  it.each([
    ["with nothing behind it", 0],
    ["with a change waiting behind it", 1],
  ])(
    "says a refusal it does not list was refused, %s",
    async (_label, behind) => {
      const unlisted = await enqueue("sale.cancel");
      await refuse(unlisted.commandId, "sku_conflict");
      if (behind > 0) {
        await enqueue("customer.create");
      }
      await mount();

      expectUnlistedRefusal();
    }
  );

  it("says the refusal in the same status region that said it was waiting", async () => {
    const unlisted = await enqueue("sale.cancel");
    await mount();
    const region = card();

    await refuse(unlisted.commandId, "sku_conflict");
    await queueChanged();

    expectUnlistedRefusal();
    expect(card()).toBe(region);
  });
});
