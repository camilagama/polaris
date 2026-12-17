import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byTag, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NEXT = "0199a0a0-0000-7000-8000-00000000c0de";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const REREAD = "Reler os pedidos";
const MORE = "Carregar mais";
const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const item = (id: string) => ({
  dueAt: "2026-11-14T15:00:00.000Z",
  dueInDays: 9,
  id,
  openedAt: "2026-10-30T15:00:00.000Z",
  organizationId: STORE,
  organizationName: "Loja da Ana",
  overdue: false,
  requesterKind: "data_subject",
  requestType: "deletion",
  stage: "role_determined",
  status: "open",
});

const page = (ids: string[], next: string | null = null) =>
  json({ cases: ids.map(item), next });

const FAILURES = [
  ["503", () => json({ error: "unavailable" }, 503), PROBLEM_TEXT.unavailable],
  ["403", () => json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
] as const satisfies readonly (readonly [string, () => Answer, string])[];

const open = (answers: Answer[]) =>
  mount(
    answers,
    json(PRIVACY),
    () => NOW,
    screenContext({ listState: "abertos", screen: "privacidade" })
  );

const dataRows = (root: FakeElement) =>
  byTag(root, "tbody").flatMap((body) => body.children);

const more = (root: FakeElement) => {
  const [button] = buttons(root, MORE);
  if (button === undefined) {
    throw new Error("no Carregar mais button");
  }
  return button;
};

const listCalls = (calls: { path: string }[]) =>
  calls.filter((call) => call.path.startsWith("/api/privacy-cases?"));

describe("Pedidos de dados: o Carregar mais que falha", () => {
  it.each(FAILURES)(
    "com %s: diz o texto da falha, não oferece reler, mantém as linhas e deixa Carregar mais tentar de novo",
    async (_name, failure, text) => {
      const { calls, document, root } = await open([
        page(["a1", "a2"], NEXT),
        failure(),
        page(["a3"]),
      ]);

      more(root).click();
      await flush();

      const alert = alertOf(root);
      expect(alert?.textContent).toBe(text);
      expect(document.activeElement).toBe(alert);
      expect(buttons(root, REREAD)).toHaveLength(0);
      expect(visibleText(root)).not.toContain(REREAD);
      expect(dataRows(root)).toHaveLength(2);
      expect(more(root).getAttribute("aria-disabled")).toBe("false");
      expect(more(root).hasAttribute("hidden")).toBe(false);

      more(root).click();
      await flush();

      expect(listCalls(calls).map((call) => call.path)).toEqual([
        "/api/privacy-cases?filter=open&limit=25",
        `/api/privacy-cases?filter=open&limit=25&after=${NEXT}`,
        `/api/privacy-cases?filter=open&limit=25&after=${NEXT}`,
      ]);
      expect(dataRows(root)).toHaveLength(3);
      expect(buttons(root, REREAD)).toHaveLength(0);
      expect(more(root).hasAttribute("hidden")).toBe(true);
    }
  );
});
