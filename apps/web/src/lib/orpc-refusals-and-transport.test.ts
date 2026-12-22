// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  endSessionHere: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("./browser-connection", () => ({
  browserConnection: {
    fetch: (request: Request, init?: RequestInit) =>
      hoisted.fetchMock(request, init),
  },
}));

vi.mock("../offline/runtime/session-ended", () => ({
  endSessionHere: hoisted.endSessionHere,
}));

const orgId = "0199c2d0-0000-7000-8000-000000000001";

const rpcOk = (json: unknown = {}) =>
  new Response(JSON.stringify({ json, meta: [] }), {
    headers: { "content-type": "application/json" },
    status: 200,
  });

const rpcRefusal = (code: string, status: number, reason?: string) =>
  new Response(
    JSON.stringify({
      json: {
        code,
        data: reason === undefined ? {} : { reason },
        defined: false,
        message: code,
        status,
      },
      meta: [],
    }),
    { headers: { "content-type": "application/json" }, status }
  );

async function load() {
  const { orpcClient } = await import("./orpc");
  const closed = await import("./organization-closed");
  const legal = await import("./legal-acceptance");
  const writes = await import("./writes-in-flight");
  const attempts = await import("../sales/sale-attempt-storage");
  return { attempts, closed, legal, orpcClient, writes };
}

function refuseWith(response: () => Response) {
  hoisted.fetchMock.mockImplementation(() => Promise.resolve(response()));
}

beforeEach(() => {
  hoisted.fetchMock.mockReset();
  hoisted.endSessionHere.mockReset();
  window.sessionStorage.clear();
  vi.resetModules();
});

describe("the client of the server calls", () => {
  it("sends every call as a POST to /rpc of this page's origin, without following redirects", async () => {
    const { orpcClient } = await load();
    hoisted.fetchMock.mockImplementation(() => Promise.resolve(rpcOk()));

    await orpcClient.sale.list({ organizationId: orgId } as never);

    const [request, init] = hoisted.fetchMock.mock.calls[0] as [
      Request,
      RequestInit,
    ];
    expect(request.method).toBe("POST");
    expect(new URL(request.url).origin).toBe(window.location.origin);
    expect(init).toMatchObject({ redirect: "manual" });
  });

  it("holds a write while it is on its way and does not hold a read", async () => {
    const { orpcClient, writes } = await load();
    const seen: Record<string, number> = {};
    hoisted.fetchMock.mockImplementation((request: Request) => {
      seen[new URL(request.url).pathname] = writes.writesInFlight();
      return Promise.resolve(rpcOk());
    });

    await orpcClient.sale.list({ organizationId: orgId } as never);
    await orpcClient.product.create({ organizationId: orgId } as never);

    expect(seen["/rpc/sale/list"]).toBe(0);
    expect(seen["/rpc/product/create"]).toBe(1);
    expect(writes.writesInFlight()).toBe(0);
  });
});

describe("a call refused because the store is closed", () => {
  it("marks the store of the request and leaves the session alone", async () => {
    const { closed, legal, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale
      .list({ organizationId: orgId } as never)
      .catch(() => undefined);

    expect(closed.organizationsClosedHere()).toEqual([orgId]);
    expect(closed.closedSaleRefusal(orgId)).toBeNull();
    expect(hoisted.endSessionHere).not.toHaveBeenCalled();
    expect(legal.isLegalAcceptanceRequired()).toBe(false);
  });

  it("marks nothing and does not end the session when the call carries no store", async () => {
    const { closed, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale.list({} as never).catch(() => undefined);

    expect(closed.organizationsClosedHere()).toEqual([]);
    expect(hoisted.endSessionHere).not.toHaveBeenCalled();
  });

  it("says the sale was not recorded when its command was sent for the first time", async () => {
    const { attempts, closed, orpcClient } = await load();
    const attempt = {
      commandId: "cmd-1",
      occurredAt: "2026-10-14T12:00:00.000Z",
      recordedAt: "2026-10-14T12:00:00.000Z",
      signature: "sig",
    };
    attempts.writeSaleAttempt(window.sessionStorage, orgId, attempt, true);
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale
      .confirm({ commandId: "cmd-1", organizationId: orgId } as never)
      .catch(() => undefined);

    expect(closed.closedSaleRefusal(orgId)).toBe("not_recorded");
  });

  it("says the server may hold the sale when that command was already sent with no answer", async () => {
    const { attempts, closed, orpcClient } = await load();
    const attempt = {
      commandId: "cmd-1",
      occurredAt: "2026-10-14T12:00:00.000Z",
      recordedAt: "2026-10-14T12:00:00.000Z",
      signature: "sig",
    };
    attempts.writeSaleAttempt(window.sessionStorage, orgId, attempt, true);
    attempts.writeSaleAttempt(
      window.sessionStorage,
      orgId,
      attempt,
      true,
      true
    );
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale
      .confirm({ commandId: "cmd-1", organizationId: orgId } as never)
      .catch(() => undefined);

    expect(closed.closedSaleRefusal(orgId)).toBe("maybe_recorded");
  });

  it("says the server may hold the sale when the device has no record of that command", async () => {
    const { closed, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale
      .confirm({ commandId: "cmd-9", organizationId: orgId } as never)
      .catch(() => undefined);

    expect(closed.closedSaleRefusal(orgId)).toBe("maybe_recorded");
  });

  it("takes a confirmation with no command ID as a first try", async () => {
    const { closed, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "organization_closed"));

    await orpcClient.sale
      .confirm({ organizationId: orgId } as never)
      .catch(() => undefined);

    expect(closed.closedSaleRefusal(orgId)).toBe("not_recorded");
  });
});

describe("the other refusals the page acts on", () => {
  it("ends the session on an UNAUTHORIZED, marking no store", async () => {
    const { closed, legal, orpcClient } = await load();
    refuseWith(() => rpcRefusal("UNAUTHORIZED", 401));

    await orpcClient.sale
      .list({ organizationId: orgId } as never)
      .catch(() => undefined);

    expect(hoisted.endSessionHere).toHaveBeenCalledTimes(1);
    expect(closed.organizationsClosedHere()).toEqual([]);
    expect(legal.isLegalAcceptanceRequired()).toBe(false);
  });

  it("asks for the legal acceptance, without ending the session or marking a store", async () => {
    const { closed, legal, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403, "legal_acceptance_required"));

    await orpcClient.sale
      .list({ organizationId: orgId } as never)
      .catch(() => undefined);

    expect(legal.isLegalAcceptanceRequired()).toBe(true);
    expect(hoisted.endSessionHere).not.toHaveBeenCalled();
    expect(closed.organizationsClosedHere()).toEqual([]);
  });

  it("does nothing on a FORBIDDEN without a reason the page knows", async () => {
    const { closed, legal, orpcClient } = await load();
    refuseWith(() => rpcRefusal("FORBIDDEN", 403));

    await orpcClient.sale
      .list({ organizationId: orgId } as never)
      .catch(() => undefined);

    expect(hoisted.endSessionHere).not.toHaveBeenCalled();
    expect(closed.organizationsClosedHere()).toEqual([]);
    expect(legal.isLegalAcceptanceRequired()).toBe(false);
  });
});
