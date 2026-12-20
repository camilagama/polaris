// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type ClosedStore,
  RENEWAL_TERM,
  renewalText,
} from "./closed-store-model";
import { StatusCard } from "./closed-store-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const NOW = Date.parse("2026-10-30T12:00:00.000Z");
const STORE: ClosedStore = {
  canRecover: true,
  deletableFrom: "2027-01-18T03:00:00.000Z",
  deletionDate: "2027-01-18",
  exportOpenUntil: "2027-01-18T03:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja de Teste",
  phase: "closing",
  recoverUntil: "2026-11-19T12:00:00.000Z",
  renewal: "not_handled",
  requestedAt: "2026-10-20T12:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const noop = () => undefined;

const card = (renewal: ClosedStore["renewal"]) =>
  renderToStaticMarkup(
    <StatusCard
      now={NOW}
      online
      onRefresh={noop}
      onUndo={noop}
      reading={false}
      store={{ ...STORE, renewal }}
    />
  );

const renewalDescription = (html: string): HTMLElement | null => {
  const host = document.createElement("div");
  host.innerHTML = html;
  const term = [...host.querySelectorAll("dt")].find(
    (dt) => dt.textContent === RENEWAL_TERM
  );
  const next = term?.nextElementSibling;
  return next?.tagName === "DD" ? (next as HTMLElement) : null;
};

describe("the renewal line of the closed store", () => {
  it.each(["cancelled", "not_handled", "pending", null] as const)(
    "shows the text of %s in a dd with text-pretty",
    (renewal) => {
      const dd = renewalDescription(card(renewal));
      expect(dd).not.toBeNull();
      expect(dd?.textContent).toBe(renewalText(renewal));
      expect(dd?.classList.contains("text-pretty")).toBe(true);
    }
  );
});
