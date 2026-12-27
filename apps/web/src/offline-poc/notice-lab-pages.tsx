import {
  type AttentionItem,
  type AttentionSummary,
  detailOf,
  saleLineTexts,
} from "../offline/attention";
import {
  type AttentionError,
  AttentionPanel,
  AttentionUnavailable,
} from "../offline/attention-panel";
import { PLAN_REFUSED_REASON } from "../offline/runtime/offline-runtime";

/**
 * Pendências in the lab of the screens (`?screen=attention`), for the interface guardrails: the panel of what the
 * server refused, over synthetic data and with no outbox. The wiring with the real outbox and the real runtime is
 * proved by `e2e/offline-attention.e2e.ts`. Only in the lab and browser-check builds.
 */
const param = (name: string) =>
  new URLSearchParams(window.location.search).get(name);

const LAB_DETAIL_OPTIONS = {
  redone: false,
  split: null,
  subscriptionAvailable: true,
};

const LAB_NAMES: ReadonlyMap<string, string> = new Map([
  ["shirt", "Camiseta Básica · Azul / M"],
  ["mug", "Caneca"],
]);

const ITEMS: AttentionItem[] = [
  {
    actions: ["resubmit", "discard"],
    blocksQueue: true,
    cause: "insufficient_stock",
    code: "insufficient_stock",
    commandId: "0199c2d0-0000-7000-8000-000000000101",
    detail: detailOf(
      "insufficient_stock",
      "sale",
      "insufficient_stock",
      LAB_DETAIL_OPTIONS
    ),
    kind: "sale",
    redone: false,
    saleLines: [
      { quantity: 1, variantId: "shirt" },
      { quantity: 2, variantId: "mug" },
    ],
    title: "Venda de R$ 20,00 · 14/10, 09:30",
  },
  {
    actions: ["discard"],
    blocksQueue: false,
    cause: "sku_conflict",
    code: "sku_conflict",
    commandId: "0199c2d0-0000-7000-8000-000000000102",
    detail: detailOf(
      "sku_conflict",
      "product",
      "sku_conflict",
      LAB_DETAIL_OPTIONS
    ),
    kind: "product",
    redone: false,
    title: "Produto Camiseta Básica de algodão com um nome bem comprido",
  },
  {
    actions: ["open_subscription", "retry"],
    blocksQueue: false,
    cause: "entitlement_changed",
    code: "entitlement_changed",
    commandId: "0199c2d0-0000-7000-8000-000000000103",
    detail: detailOf(
      "entitlement_changed",
      "stock",
      "entitlement_changed",
      LAB_DETAIL_OPTIONS
    ),
    kind: "stock",
    redone: false,
    title: "Entrada de estoque",
  },
  {
    actions: ["redo_sale", "sign_in_again", "discard"],
    blocksQueue: false,
    cause: "authorization_revoked",
    code: "authorization_revoked",
    commandId: "0199c2d0-0000-7000-8000-000000000104",
    detail: detailOf(
      "authorization_revoked",
      "sale",
      "authorization_revoked",
      LAB_DETAIL_OPTIONS
    ),
    kind: "sale",
    redone: false,
    saleLines: [{ quantity: 1, variantId: "removed" }],
    title: "Venda de R$ 89,90 · 01/11, 14:20",
  },
];

const noop = () => undefined;

function withoutSubscription(entry: AttentionItem): AttentionItem {
  return entry.cause === "entitlement_changed"
    ? {
        ...entry,
        actions: ["retry"],
        detail: detailOf(
          "entitlement_changed",
          "stock",
          "entitlement_changed",
          {
            ...LAB_DETAIL_OPTIONS,
            subscriptionAvailable: false,
          }
        ),
      }
    : entry;
}
const FIRST_ID = "0199c2d0-0000-7000-8000-000000000101";

export function AttentionLabPage() {
  const state = param("state");
  if (state === "unavailable") {
    return (
      <AttentionUnavailable
        reason={param("motivo") === "plano" ? PLAN_REFUSED_REASON : null}
      />
    );
  }
  const error: AttentionError | null =
    state === "error"
      ? {
          commandId: FIRST_ID,
          message: "Não foi possível reenviar. Tente de novo.",
        }
      : null;
  let summary: AttentionSummary = { items: ITEMS, waitingBehind: 2 };
  if (state === "empty") {
    summary = { items: [], waitingBehind: 0 };
  } else if (param("assinatura") === "off") {
    summary = { items: ITEMS.map(withoutSubscription), waitingBehind: 2 };
  }
  return (
    <AttentionPanel
      canAdjustStock
      error={error}
      onDiscard={noop}
      onResubmit={noop}
      onSignInAgain={noop}
      saleLines={saleLineTexts(summary.items, LAB_NAMES)}
      summary={summary}
      variantNames={LAB_NAMES}
    />
  );
}
