import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { AccessLogEntry, AccessLogPage } from "./types";
import { CASE_FORMAT, NO_MORE_ACCESS } from "./views/access-log";

const PROCESS = "0000001-55.2026.8.26.0100";
const CURSOR = "0199a0a0-0000-7000-8000-00000000c0de";
const READER = { ...OWNER, capabilities: ["access_log:read"] };
const FIELDS = [
  "registro-processo",
  "registro-valor",
  "registro-inicio",
  "registro-fim",
];

const ENTRY: AccessLogEntry = {
  event: "login_succeeded",
  id: CURSOR,
  ip: "203.0.113.7",
  occurredAt: "2026-10-20T13:05:07.000Z",
  requestId: "req-1",
  userId: "user_abc-123",
};

const pageOf = (
  entries: AccessLogEntry[],
  next: string | null = null
): AccessLogPage => ({ entries, next });

const screen = (answers: Answer[]) =>
  mount(
    answers,
    json(READER),
    undefined,
    screenContext({ screen: "registro" })
  );

async function ask(root: FakeElement) {
  byId(root, "registro-processo").value = PROCESS;
  byId(root, "registro-valor").value = "user_abc-123";
  byId(root, "registro-inicio").value = "2026-10-01";
  byId(root, "registro-fim").value = "2026-10-31";
  buttons(root, "Consultar")[0]?.click();
  await flush();
}

function chooseKind(root: FakeElement, value: "ip" | "user") {
  const kind = byId(root, "registro-tipo");
  kind.value = value;
  kind.dispatch("change");
}

const statusTexts = (root: FakeElement) =>
  allElements(root)
    .filter((element) => element.getAttribute("role") === "status")
    .map((element) => element.textContent);

const moreButton = (root: FakeElement) =>
  buttons(root, "Próxima página")[0] as FakeElement;

describe("the fields of the query", () => {
  it("take a whole case number, user or IP, and no more than the server does", async () => {
    const { root } = await screen([]);
    const limit = (id: string) => byId(root, id).getAttribute("maxlength");

    expect(limit("registro-processo")).toBe(String(CASE_FORMAT.length));
    expect(limit("registro-valor")).toBe("64");
    chooseKind(root, "ip");
    expect(limit("registro-valor")).toBe("45");
    chooseKind(root, "user");
    expect(limit("registro-valor")).toBe("64");
  });

  it("keep what is typed out of the browser's autofill and spelling check", async () => {
    const { root } = await screen([]);

    for (const id of FIELDS) {
      expect(byId(root, id).getAttribute("autocomplete")).toBe("off");
      expect(byId(root, id).getAttribute("spellcheck")).toBe("false");
    }
  });

  it("are each read with their hint and their error line, which is announced when it changes", async () => {
    const { root } = await screen([]);

    for (const id of FIELDS) {
      const described = byId(root, id).getAttribute("aria-describedby") ?? "";
      const lines = described.split(" ").map((line) => byId(root, line));
      expect(lines.map((line) => line.getAttribute("class"))).toEqual([
        "hint",
        "field-error",
      ]);
      expect(lines[1]?.getAttribute("aria-live")).toBe("polite");
    }
  });

  it("explain the filter that is chosen", async () => {
    const { root } = await screen([]);

    chooseKind(root, "ip");

    expect(byId(root, "registro-valor-dica").textContent).toBe(
      "O endereço IP exato, inteiro e sem máscara."
    );
  });
});

describe("what stays on the screen", () => {
  it("does not keep saying it is consulting after the server refuses a field", async () => {
    const { root } = await screen([json({ error: "invalid_filter" }, 400)]);

    await ask(root);

    expect(byId(root, "registro-valor-erro").textContent).not.toBe("");
    expect(statusTexts(root)).not.toContain("Consultando…");
  });

  it("marks the next page button as busy while it is being read", async () => {
    let release: (response: Response) => void = () => undefined;
    const { root } = await screen([
      json(pageOf([ENTRY], CURSOR)),
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    ]);
    await ask(root);

    moreButton(root).click();
    await flush();
    expect(moreButton(root).getAttribute("aria-disabled")).toBe("true");

    release(json(pageOf([])));
    await flush();
    expect(moreButton(root).getAttribute("aria-disabled")).toBe("false");
  });

  it("takes the previous lines off when the next page comes empty", async () => {
    const { root } = await screen([
      json(pageOf([ENTRY], CURSOR)),
      json(pageOf([])),
    ]);
    await ask(root);
    expect(byTag(root, "tbody")).toHaveLength(1);

    moreButton(root).click();
    await flush();

    expect(statusTexts(root)).toContain(NO_MORE_ACCESS);
    expect(byTag(root, "tbody")).toHaveLength(0);
  });

  it("counts one access in the singular", async () => {
    const { root } = await screen([json(pageOf([ENTRY]))]);

    await ask(root);

    expect(statusTexts(root)).toContain("1 acesso nesta página.");
  });

  it("drops the lines of one kind of filter when the other is chosen", async () => {
    const { root } = await screen([json(pageOf([ENTRY], CURSOR))]);
    await ask(root);
    expect(byTag(root, "tbody")).toHaveLength(1);
    expect(moreButton(root).hasAttribute("hidden")).toBe(false);

    chooseKind(root, "ip");

    expect(byTag(root, "tbody")).toHaveLength(0);
    expect(moreButton(root).hasAttribute("hidden")).toBe(true);
  });

  it("leaves neither the period nor the count when the page is hidden", async () => {
    const page = await screen([json(pageOf([ENTRY]))]);
    await ask(page.root);
    expect(visibleText(page.root)).toContain("1 acesso nesta página.");

    page.document.defaultView.dispatch("pagehide");

    expect(byId(page.root, "registro-inicio").value).toBe("");
    expect(byId(page.root, "registro-fim").value).toBe("");
    expect(visibleText(page.root)).not.toContain("acesso nesta página");
  });
});
