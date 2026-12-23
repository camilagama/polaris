import { describe, expect, it } from "vitest";
import { type AlertSignal, alertSignals, criticalRoutes } from "./alerts";

/**
 * The runbook check reads neither the latency limit of each route nor a filter
 * the registry no longer has, so both are written out here: whoever runs the
 * alerts takes them from the registry.
 */

describe("the latency limits of the critical routes", () => {
  it("are the p95 of each route, in milliseconds", () => {
    expect(criticalRoutes).toEqual([
      { p95Ms: 1500, route: "/rpc/sale/confirm" },
      { p95Ms: 3000, route: "/rpc/sync/push" },
      { p95Ms: 2000, route: "/rpc/sync/pull" },
      { p95Ms: 3000, route: "/rpc/sync/bootstrapPage" },
      { p95Ms: 1500, route: "/api/auth/*" },
      { p95Ms: 8000, route: "/api/products/:productId/media" },
    ]);
  });
});

describe("the filters of the alert signals", () => {
  it("are one for each signal that does not read every occurrence of its events", () => {
    const signals: readonly AlertSignal[] = alertSignals;
    const filters = Object.fromEntries(
      signals.flatMap(({ id, source }) =>
        source.where === undefined ? [] : [[id, source.where]]
      )
    );

    expect(filters).toEqual({
      "agendador-falhando": 'outcome = "failure"',
      "cobranca-provedor-nao-confirmou":
        'reason in ("previous_checkout_unverified", "previous_renewal_cancel_unverified")',
      "cota-de-transformacao": 'errorCode = "9422"',
      "erros-de-banco": "sqlState exists, or the event is not server_error",
      "http-5xx": "httpStatus >= 500, or the event is not server_error",
      "latencia-p95": 'route in criticalRoutes and outcome != "rejected"',
      "outbox-parado": 'job = "outbox.dispatch" and outcome = "success"',
      "rejeicao-no-sync":
        'reason in ("session_changed", "lease_invalid", "authorization_revoked")',
      "serie-parada": "stopped = true",
    });
  });
});
