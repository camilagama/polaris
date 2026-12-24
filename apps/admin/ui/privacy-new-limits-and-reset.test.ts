import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * Abrir atendimento de privacidade: the first and the last day the request may have arrived, what one try leaves for
 * the next, and what leaves the page with it.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const OPEN = "Abrir atendimento de privacidade";

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const storePage = () =>
  json({
    next: null,
    organizations: [summary({ id: STORE, name: "Loja da Ana" })],
  });

const ready = (answers: Answer[], now: Date = NOW) =>
  mount(
    [storePage(), ...answers],
    json(PRIVACY),
    () => now,
    screenContext({ screen: "privacidade-novo", store: STORE })
  );

const setValue = (root: FakeElement, id: string, value: string) => {
  const field = byId(root, id);
  field.value = value;
  field.dispatch("input");
  field.dispatch("change");
};

const fill = (root: FakeElement, day = "") => {
  setValue(root, "privacidade-motivo", "Pedido de exclusão da conta");
  setValue(root, "privacidade-canal", "email");
  setValue(root, "privacidade-tipo", "deletion");
  setValue(root, "privacidade-quem", "data_subject");
  setValue(root, "privacidade-recebido", day);
};

const submit = async (root: FakeElement) => {
  buttons(root, OPEN)[0]?.click();
  await flush();
};

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const pending: Answer = () => new Promise<Response>(() => undefined);

describe("the day the request arrived", () => {
  it("takes today from the first instant of the day in Brasília", async () => {
    const { calls, root } = await ready(
      [pending],
      new Date("2026-11-05T03:00:00.000Z")
    );
    fill(root, "2026-11-05");

    await submit(root);

    expect(JSON.parse(String(posts(calls)[0]?.init.body)).receivedAt).toBe(
      "2026-11-05T03:00:00.000Z"
    );
  });

  it("refuses a day that began more than 365 days ago", async () => {
    const { calls, root } = await ready([]);
    fill(root, "2025-11-05");

    await submit(root);

    expect(visibleText(root)).toContain(
      "A data de recebimento vai até um ano atrás."
    );
    expect(posts(calls)).toHaveLength(0);
  });
});

describe("a new try", () => {
  it("drops the refusal of a day that midnight made valid, untouched", async () => {
    const clock = new Date("2026-11-05T02:59:00.000Z");
    const { calls, root } = await ready([pending], clock);
    fill(root, "2026-11-05");
    await submit(root);
    expect(visibleText(root)).toContain(
      "A data de recebimento não pode ser depois de hoje."
    );

    clock.setTime(Date.parse("2026-11-05T03:01:00.000Z"));
    await submit(root);

    expect(posts(calls)).toHaveLength(1);
    expect(byId(root, "privacidade-recebido-erro").textContent).toBe("");
    expect(
      byId(root, "privacidade-recebido").getAttribute("aria-invalid")
    ).toBeNull();
  });

  it("drops the notice of the server's answer to the try before", async () => {
    const { root } = await ready([json({}, 404)]);
    fill(root);
    await submit(root);
    expect(alertOf(root)?.textContent).toBe("Esta loja não foi encontrada.");

    setValue(root, "privacidade-motivo", " ");
    await submit(root);

    expect(alertOf(root)).toBeUndefined();
  });
});

describe("the store chosen and the page left", () => {
  it("gives the focus to the reason once the store is chosen by the search", async () => {
    const { document, root, search } = await mount(
      [storePage()],
      json(PRIVACY),
      () => NOW,
      screenContext({ screen: "privacidade-novo" })
    );
    await search("Loja");

    buttons(root, "Escolher loja")[0]?.click();

    expect(document.activeElement).toBe(byId(root, "privacidade-motivo"));
  });

  it("keeps no day of arrival after the page is left", async () => {
    const { document, root } = await ready([]);
    fill(root, "2026-11-01");

    document.defaultView.dispatch("pagehide");

    expect(byId(root, "privacidade-recebido").value).toBe("");
  });
});
