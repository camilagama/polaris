import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement } from "./test-dom";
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

const FIELDS = [
  "concessao-chave",
  "concessao-valor",
  "concessao-horas",
  "concessao-motivo",
] as const;

type Mounted = Awaited<ReturnType<typeof mount>>;

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const openForm = async (answers: Parameters<typeof mount>[0] = []) => {
  const mounted = await mount(
    [json(detail), ...answers],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  await click(mounted.root, "Dar uma liberação temporária");
  return mounted;
};

const set = (mounted: Mounted, id: (typeof FIELDS)[number], text: string) => {
  byId(mounted.root, id).value = text;
};

const fill = (
  mounted: Mounted,
  typed: { hours: string; reason: string; value: string }
) => {
  const key = byId(mounted.root, "concessao-chave");
  key.value = "variants.active.max";
  key.dispatch("change");
  set(mounted, "concessao-valor", typed.value);
  set(mounted, "concessao-horas", typed.hours);
  set(mounted, "concessao-motivo", typed.reason);
};

const submit = (mounted: Mounted) =>
  click(mounted.root, "Revisar a liberação temporária");

const errorText = (mounted: Mounted) =>
  byId(mounted.root, "concessao-erro").textContent;

const invalid = (mounted: Mounted) =>
  FIELDS.filter(
    (id) => byId(mounted.root, id).getAttribute("aria-invalid") === "true"
  );

const GOOD = { hours: "48", reason: "Compensação pela queda", value: "2000" };

const cases = [
  {
    change: (mounted: Mounted) => {
      set(mounted, "concessao-horas", "48");
      byId(mounted.root, "concessao-horas").dispatch("input");
    },
    field: "concessao-horas",
    name: "the length",
    typed: { ...GOOD, hours: "0" },
  },
  {
    change: (mounted: Mounted) => {
      set(mounted, "concessao-valor", "2000");
      byId(mounted.root, "concessao-valor").dispatch("input");
    },
    field: "concessao-valor",
    name: "the value",
    typed: { ...GOOD, value: "muitos" },
  },
  {
    change: (mounted: Mounted) => {
      set(mounted, "concessao-motivo", "Compensação");
      byId(mounted.root, "concessao-motivo").dispatch("input");
    },
    field: "concessao-motivo",
    name: "the reason",
    typed: { ...GOOD, reason: "" },
  },
] as const;

describe("a mistake in the grant form goes away when the field is corrected", () => {
  it.each(cases)(
    "$name: the line and the mark go when it changes",
    async ({ change, field, typed }) => {
      const mounted = await openForm();
      fill(mounted, typed);
      await submit(mounted);

      expect(errorText(mounted)).not.toBe("");
      expect(invalid(mounted)).toEqual([field]);
      expect(mounted.document.activeElement?.getAttribute("id")).toBe(field);

      change(mounted);

      expect(errorText(mounted)).toBe("");
      expect(invalid(mounted)).toEqual([]);
    }
  );

  it("the length also goes on the change event", async () => {
    const mounted = await openForm();
    fill(mounted, { ...GOOD, hours: "0" });
    await submit(mounted);

    set(mounted, "concessao-horas", "48");
    byId(mounted.root, "concessao-horas").dispatch("change");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });

  it.each([
    ["concessao-valor", "input"],
    ["concessao-valor", "change"],
    ["concessao-motivo", "change"],
    ["concessao-chave", "input"],
  ] as const)(
    "%s on %s clears the line of a form reopened by the server's refusal",
    async (id, event) => {
      const mounted = await openForm([json({ error: "invalid_value" }, 400)]);
      fill(mounted, GOOD);
      await submit(mounted);
      await click(mounted.root, "Confirmar liberação temporária");

      expect(errorText(mounted)).not.toBe("");

      byId(mounted.root, id).dispatch(event);

      expect(errorText(mounted)).toBe("");
      expect(invalid(mounted)).toEqual([]);
    }
  );

  it("the resource: choosing another one clears the line", async () => {
    const mounted = await openForm();
    await submit(mounted);

    expect(errorText(mounted)).toBe("Escolha o recurso ou limite da lista.");
    expect(invalid(mounted)).toEqual(["concessao-chave"]);

    const key = byId(mounted.root, "concessao-chave");
    key.value = "offline.write";
    key.dispatch("change");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });

  it("the value of a capability clears the line on change", async () => {
    const mounted = await openForm();
    fill(mounted, { ...GOOD, hours: "0" });
    const key = byId(mounted.root, "concessao-chave");
    key.value = "offline.write";
    key.dispatch("change");
    await submit(mounted);

    expect(errorText(mounted)).not.toBe("");

    byId(mounted.root, "concessao-valor").dispatch("change");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });

  it("changing a field other than the wrong one also clears the single line", async () => {
    const mounted = await openForm();
    fill(mounted, { ...GOOD, hours: "0" });
    await submit(mounted);

    set(mounted, "concessao-motivo", "Outro motivo");
    byId(mounted.root, "concessao-motivo").dispatch("input");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });

  it("submitting still wrong says the mistake again", async () => {
    const mounted = await openForm();
    fill(mounted, { ...GOOD, hours: "0" });
    await submit(mounted);
    set(mounted, "concessao-horas", "0");
    byId(mounted.root, "concessao-horas").dispatch("input");
    expect(errorText(mounted)).toBe("");

    await submit(mounted);

    expect(errorText(mounted)).toContain("Escreva o prazo em horas inteiras");
    expect(invalid(mounted)).toEqual(["concessao-horas"]);
    expect(mounted.document.activeElement?.getAttribute("id")).toBe(
      "concessao-horas"
    );
  });

  it("a form that comes back filled from the review clears the line when the value changes", async () => {
    const mounted = await openForm();
    fill(mounted, GOOD);
    await submit(mounted);
    await click(mounted.root, "Voltar");

    expect(byId(mounted.root, "concessao-valor").value).toBe(GOOD.value);
    expect(byId(mounted.root, "concessao-horas").value).toBe(GOOD.hours);
    expect(byId(mounted.root, "concessao-chave").value).toBe(
      "variants.active.max"
    );
    expect(byId(mounted.root, "concessao-motivo").value).toBe(GOOD.reason);
    expect(byId(mounted.root, "concessao-contador").textContent).toMatch(
      new RegExp(`^${[...GOOD.reason].length} de `)
    );

    set(mounted, "concessao-valor", "muitos");
    await submit(mounted);

    expect(errorText(mounted)).not.toBe("");
    expect(invalid(mounted)).toEqual(["concessao-valor"]);

    set(mounted, "concessao-valor", GOOD.value);
    byId(mounted.root, "concessao-valor").dispatch("input");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });

  it("a capability comes back from the review with its yes or no, the length and the reason", async () => {
    const mounted = await openForm();
    const key = byId(mounted.root, "concessao-chave");
    key.value = "offline.write";
    key.dispatch("change");
    set(mounted, "concessao-valor", "false");
    set(mounted, "concessao-horas", GOOD.hours);
    set(mounted, "concessao-motivo", GOOD.reason);
    await submit(mounted);
    await click(mounted.root, "Voltar");

    expect(byId(mounted.root, "concessao-chave").value).toBe("offline.write");
    expect(byId(mounted.root, "concessao-valor").tagName).toBe("select");
    expect(byId(mounted.root, "concessao-valor").value).toBe("false");
    expect(byId(mounted.root, "concessao-horas").value).toBe(GOOD.hours);
    expect(byId(mounted.root, "concessao-motivo").value).toBe(GOOD.reason);
  });

  it("the server's refusal is said and focused, and goes on the first change", async () => {
    const mounted = await openForm([json({ error: "invalid_period" }, 400)]);
    fill(mounted, GOOD);
    await submit(mounted);
    await click(mounted.root, "Confirmar liberação temporária");

    expect(errorText(mounted)).toContain("O prazo não foi aceito");
    expect(mounted.document.activeElement?.getAttribute("id")).toBe(
      "concessao-erro"
    );

    set(mounted, "concessao-horas", "24");
    byId(mounted.root, "concessao-horas").dispatch("input");

    expect(errorText(mounted)).toBe("");
    expect(invalid(mounted)).toEqual([]);
  });
});
