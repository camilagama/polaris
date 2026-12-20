import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ACCESS_EXPIRED_BODY,
  ACCESS_RETURNS_BY_ITSELF,
  OfflineAccessExpiredView,
  storedChangesText,
} from "./offline-access-expired";
import type { RuntimeSnapshot } from "./offline-runtime";

const CLASS_ATTRIBUTE = /class="([^"]*)"/;

const snapshot: RuntimeSnapshot = {
  bootstrapped: false,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: "2026-10-17T12:00:00.000Z",
  legalAcceptanceRequired: false,
  online: false,
  organizationClosed: false,
  phase: "expired",
  reason: "offline_access_expired",
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

function paragraphBlockClasses(html: string): string[] {
  const body = html.indexOf(`<p>${ACCESS_EXPIRED_BODY}</p>`);
  expect(body, "parágrafo do corpo do aviso").toBeGreaterThan(-1);
  const open = html.lastIndexOf("<div", body);
  const tag = html.slice(open, html.indexOf(">", open));
  const classes = CLASS_ATTRIBUTE.exec(tag);
  return (classes?.[1] ?? "").split(" ");
}

describe("offline access expired text balance", () => {
  it("the block of paragraphs avoids a lone last word and keeps the texts", () => {
    const html = renderToStaticMarkup(
      <OfflineAccessExpiredView snapshot={snapshot} />
    );
    expect(paragraphBlockClasses(html)).toContain("text-pretty");
    expect(html).toContain(`<p>${ACCESS_EXPIRED_BODY}</p>`);
    expect(html).toContain(storedChangesText(0));
    expect(html).toContain(`<p>${ACCESS_RETURNS_BY_ITSELF}</p>`);
  });
});
