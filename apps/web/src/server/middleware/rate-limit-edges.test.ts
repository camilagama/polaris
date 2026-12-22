import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  RateLimitBinding,
  ServerEnv,
  WorkerBindings,
} from "../environment";
import {
  createRateLimitMiddleware,
  mediaUploadRateLimitMiddleware,
  RPC_WRITE_RULE,
  rpcProcedureKind,
  rpcRateLimitMiddleware,
} from "./rate-limit";
import { requestIdMiddleware } from "./request-id";

const secret = "a".repeat(32);

function limiter(success: boolean) {
  return {
    limit: vi.fn((_options: { key: string }) => Promise.resolve({ success })),
  } satisfies RateLimitBinding;
}

function bindings(overrides: Partial<WorkerBindings> = {}): WorkerBindings {
  return {
    BETTER_AUTH_BASE_URL: "http://localhost:8787",
    BETTER_AUTH_SECRET: secret,
    HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
    ...overrides,
  };
}

function appWith(
  middleware: ReturnType<typeof createRateLimitMiddleware>,
  path: string
) {
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.use(path, middleware);
  app.all("*", (context) => context.json({ reached: true }));
  return app;
}

describe("the methods that run no procedure", () => {
  it.each(["GET", "HEAD", "OPTIONS"])(
    "count a %s against no bucket",
    (method) => {
      const request = new Request(
        "https://polaris.example.invalid/rpc/sale/confirm",
        {
          method,
        }
      );

      expect(rpcProcedureKind(request)).toBeNull();
    }
  );

  it("leave a HEAD to the handler without asking the limiter", async () => {
    const binding = limiter(false);
    const app = appWith(rpcRateLimitMiddleware, "/rpc/*");

    const response = await app.request(
      "/rpc/sale/confirm",
      { headers: { "cf-connecting-ip": "203.0.113.9" }, method: "HEAD" },
      bindings({ RPC_MUTATION_RATE_LIMIT: binding })
    );

    expect(response.status).toBe(200);
    expect(binding.limit).not.toHaveBeenCalled();
  });
});

describe("the session bucket and the length of the cookie's token", () => {
  async function sessionKeys(token: string) {
    const binding = limiter(true);
    await appWith(rpcRateLimitMiddleware, "/rpc/*").request(
      "/rpc/sale/confirm",
      {
        headers: { cookie: `better-auth.session_token=${token}` },
        method: "POST",
      },
      bindings({ RPC_MUTATION_RATE_LIMIT: binding })
    );
    return binding.limit.mock.calls
      .map(([options]) => options.key)
      .filter((key) => key.startsWith("rpc-mutation-session:"));
  }

  it("counts a token of 512 characters and none of 513", async () => {
    expect(await sessionKeys("t".repeat(512))).toHaveLength(1);
    expect(await sessionKeys("t".repeat(513))).toEqual([]);
  });
});

describe("a limiter without its secret", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lets the request through and warns once, naming the scope", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const binding = limiter(false);
    const app = appWith(
      createRateLimitMiddleware({
        route: () => "/rpc/sale/confirm",
        rule: () => RPC_WRITE_RULE,
      }),
      "/rpc/*"
    );
    const { BETTER_AUTH_SECRET: _unset, ...env } = bindings({
      RPC_MUTATION_RATE_LIMIT: binding,
    });
    const headers = { "cf-connecting-ip": "203.0.113.9" };

    const first = await app.request(
      "/rpc/sale/confirm",
      { headers, method: "POST" },
      env
    );
    const second = await app.request(
      "/rpc/sale/confirm",
      { headers, method: "POST" },
      env
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(binding.limit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "rate_limit_binding_missing",
        scope: "rpc-mutation",
      })
    );
  });
});

describe("the log of a refused media upload", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names the pattern of the route, never the path the client sent", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const app = appWith(
      mediaUploadRateLimitMiddleware,
      "/api/products/:productId/media"
    );

    const response = await app.request(
      "/api/products/p1/media",
      { headers: { "cf-connecting-ip": "203.0.113.9" }, method: "POST" },
      bindings({ MEDIA_UPLOAD_RATE_LIMIT: limiter(false) })
    );

    expect(response.status).toBe(429);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      bucket: "media-upload",
      event: "rate_limited",
      route: "/api/products/:productId/media",
      scope: "media-upload",
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("p1");
  });
});
