import { describe, expect, it } from "vitest";
import { MAX_REASON_LENGTH } from "./grant-limits";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
import { flush, json, mount, OWNER, screenContext } from "./test-page";
import type { SupportCaseDetail } from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";

const detail: SupportCaseDetail = {
  audit: [],
  case: {
    closedAt: null,
    context: null,
    id: CASE,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu mais variantes por uma semana",
    resolution: null,
    status: "open",
  },
  grants: [],
};

const open = () =>
  mount(
    [json(detail)],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );

type Mounted = Awaited<ReturnType<typeof open>>;

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const counterText = (mounted: Mounted) =>
  byId(mounted.root, "concessao-contador").textContent;

const type = (mounted: Mounted, text: string) => {
  const field = byId(mounted.root, "concessao-motivo");
  field.value = text;
  field.dispatch("input");
};

const review = async (mounted: Mounted) => {
  const key = byId(mounted.root, "concessao-chave");
  key.value = "variants.active.max";
  key.dispatch("change");
  byId(mounted.root, "concessao-valor").value = "2000";
  byId(mounted.root, "concessao-horas").value = "48";
  await click(mounted.root, "Revisar a liberação temporária");
};

const said = (length: number) => `${length} de ${MAX_REASON_LENGTH} caracteres`;

describe("the counter of a grant's reason counts the text that will be sent", () => {
  it("ignores the spaces at the ends, and only spaces is 0", async () => {
    const mounted = await open();
    await click(mounted.root, "Dar uma liberação temporária");

    type(mounted, "  abc  ");
    expect(counterText(mounted)).toBe(said(3));

    type(mounted, "     ");
    expect(counterText(mounted)).toBe(said(0));
  });

  it("keeps the spaces inside the text and counts an emoji as one", async () => {
    const mounted = await open();
    await click(mounted.root, "Dar uma liberação temporária");

    type(mounted, " 😀 a ");

    expect(counterText(mounted)).toBe(said(3));
  });

  it("says 300 for 300 characters and a trailing space, and the review opens", async () => {
    const mounted = await open();
    await click(mounted.root, "Dar uma liberação temporária");
    const reason = `${"x".repeat(MAX_REASON_LENGTH)} `;
    type(mounted, reason);

    expect(counterText(mounted)).toBe(said(MAX_REASON_LENGTH));

    await review(mounted);

    expect(
      buttons(mounted.root, "Confirmar liberação temporária")
    ).toHaveLength(1);
  });

  it("says 301 for 301 characters and refuses with the focus on the field", async () => {
    const mounted = await open();
    await click(mounted.root, "Dar uma liberação temporária");
    type(mounted, ` ${"x".repeat(MAX_REASON_LENGTH + 1)}`);

    expect(counterText(mounted)).toBe(said(MAX_REASON_LENGTH + 1));

    await review(mounted);

    expect(
      buttons(mounted.root, "Confirmar liberação temporária")
    ).toHaveLength(0);
    expect(visibleText(mounted.root)).toContain(
      `O motivo aceita até ${MAX_REASON_LENGTH} caracteres.`
    );
    expect(mounted.document.activeElement?.getAttribute("aria-invalid")).toBe(
      "true"
    );
  });

  it("keeps the text and the right counter when the review goes back to the form", async () => {
    const mounted = await open();
    await click(mounted.root, "Dar uma liberação temporária");
    type(mounted, "  motivo  ");
    await review(mounted);

    await click(mounted.root, "Voltar");

    expect(byId(mounted.root, "concessao-motivo").value).toBe("motivo");
    expect(counterText(mounted)).toBe(said(6));
  });
});
