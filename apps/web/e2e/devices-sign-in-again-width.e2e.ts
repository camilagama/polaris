/// <reference lib="dom" />

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { signOfflineLease } from "../src/lib/offline-lease-token";
import { SESSION_ENDED_TITLE } from "../src/lib/session-ended-text";
import { serveHealth, WORKER_MARK } from "./worker-mark";

const ORGANIZATION_ID = "0199c2d0-0000-7000-8000-00000000a001";
const USER_ID = "user-do-teste";
const LEASE_KEY = {
  id: "teste",
  secret: "teste-secret-teste-secret-teste-secret-0123456789",
};
const HOUR = 3_600_000;
const NOW = new Date("2026-10-14T15:00:00-03:00");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const device = (n: number, label: string) => ({
  createdAt: new Date(NOW.getTime() - 318 * HOUR).toISOString(),
  id: uuid(n),
  label,
  lastSeenAt: new Date(NOW.getTime() - n * 8 * HOUR).toISOString(),
  revokedAt: null,
});
const DEVICES = [device(1, "Caixa da loja"), device(2, "Celular da Ana")];

const json = (body: unknown, status = 200) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
const rpcError = (status: number, code: string, reason?: string) =>
  json(
    {
      code,
      data: reason ? { reason } : undefined,
      defined: false,
      message: code,
      status,
    },
    status
  );

const inputOf = (route: { request: () => { postDataJSON: () => unknown } }) =>
  (route.request().postDataJSON() as { json: Record<string, unknown> }).json;

/** The server by network interception, with the answer "revogar" gets; the runtime needs the rest to know this device. */
async function serve(page: Page, revokeAnswer: ReturnType<typeof json>) {
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/rpc/**", (route) => route.abort("internetdisconnected"));
  const answers: Record<string, unknown> = {
    "**/rpc/device/check": { device: DEVICES[0] },
    "**/rpc/device/list": { devices: DEVICES },
    "**/rpc/device/register": { device: DEVICES[0] },
    "**/rpc/organization/listMine": {
      organizations: [
        {
          id: ORGANIZATION_ID,
          name: "Loja do teste",
          role: "owner",
          timezone: "America/Sao_Paulo",
        },
      ],
    },
    "**/rpc/sale/list": { sales: [] },
    "**/rpc/sync/getCursor": { cursor: "0" },
    "**/rpc/sync/pull": { changes: [], hasMore: false, nextCursor: "0" },
  };
  for (const [url, body] of Object.entries(answers)) {
    // biome-ignore lint/performance/noAwaitInLoops: the routes are registered before the page opens
    await page.route(url, (route) => route.fulfill(json(body)));
  }
  await page.route("**/rpc/sync/bootstrapPage", (route) =>
    route.fulfill(
      json({
        collection: inputOf(route).collection,
        nextAfterId: null,
        rows: [],
      })
    )
  );
  await page.route("**/rpc/device/revoke", (route) =>
    route.fulfill(revokeAnswer)
  );
  await page.route("**/rpc/offline/issueLease", async (route) => {
    const input = inputOf(route) as {
      deviceId: string;
      organizationId: string;
    };
    const issuedAt = new Date(NOW);
    const expiresAt = new Date(issuedAt.getTime() + 72 * HOUR);
    const lease = await signOfflineLease(
      buildOfflineLeaseClaims({
        capabilities: ["customer:create"],
        deviceId: input.deviceId,
        epoch: 0,
        expiresAt,
        grantId: uuid(901),
        issuedAt,
        organizationId: input.organizationId,
        userId: USER_ID,
      }),
      LEASE_KEY
    );
    await route.fulfill(
      json({
        expiresAt: expiresAt.toISOString(),
        grantId: uuid(901),
        issuedAt: issuedAt.toISOString(),
        lease,
      })
    );
  });
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ user: { id: USER_ID } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
}

const list = (page: Page) =>
  page.getByRole("region", { name: "Aparelhos desta conta" });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("the element is not on the page");
  }
  return { right: box.x + box.width, width: box.width, x: box.x };
}

const STATES = [
  {
    answer: rpcError(403, "FORBIDDEN", "fresh_session_required"),
    name: "login antigo",
    title: "Entre de novo para continuar",
  },
  {
    answer: rpcError(401, "UNAUTHORIZED"),
    name: "sessão encerrada",
    title: SESSION_ENDED_TITLE,
  },
  {
    answer: json({
      device: { ...DEVICES[1], revokedAt: NOW.toISOString() },
      endedCurrentSession: true,
      endedSessionCount: 0,
      revokedGrantIds: [uuid(900)],
    }),
    name: "este navegador desligado",
    title: "Este navegador saiu da sua conta",
  },
];

/** Opens Aparelhos, measures the list, then revokes the other device to bring the block up. */
async function openBlock(
  page: Page,
  width: number,
  state: (typeof STATES)[number]
) {
  await page.setViewportSize({ height: 800, width });
  await serve(page, state.answer);
  await page.goto("/devices");
  const revoke = page.getByRole("button", {
    name: "Revogar o aparelho Celular da Ana",
  });
  await expect(revoke).toBeEnabled({ timeout: 20_000 });
  const listBox = await boxOf(list(page));
  await revoke.click();
  await page
    .getByRole("button", { exact: true, name: "Revogar aparelho" })
    .click();
  const block = page.getByRole("alert").filter({ hasText: state.title });
  await expect(block).toBeVisible();
  return { block, listBox };
}

for (const state of STATES) {
  test(`a 1280 px o bloco de ${state.name} termina onde a lista termina`, async ({
    page,
  }) => {
    const { block, listBox } = await openBlock(page, 1280, state);
    const blockBox = await boxOf(block);
    const column = await boxOf(block.locator(".."));
    // the column is wider than the list: without the limit the block would pass the list's edge
    expect(column.right).toBeGreaterThan(listBox.right + 1);
    expect(blockBox.x).toBeCloseTo(listBox.x, 0);
    expect(blockBox.right).toBeCloseTo(listBox.right, 0);
  });

  for (const width of [320, 360]) {
    test(`a ${width} px o bloco de ${state.name} ocupa a coluna inteira`, async ({
      page,
    }) => {
      const { block } = await openBlock(page, width, state);
      const blockBox = await boxOf(block);
      const column = await boxOf(block.locator(".."));
      expect(blockBox.x).toBeCloseTo(column.x, 0);
      expect(blockBox.width).toBeCloseTo(column.width, 0);
    });
  }
}
