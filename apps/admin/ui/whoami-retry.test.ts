import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  allElements,
  buttons,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  accessRedirect,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

/**
 * "Tentar de novo" on the page's opening: when `/api/whoami` fails the operator can read it again without reloading.
 * The button repeats only that read, waits for the answer without leaving, never shows for a failure that reading
 * again does not fix, and a read the operator asked for moves the focus (to the first heading when it works, to the
 * notice when it fails again). The screen used here asks nothing after the identification.
 */

const SETTINGS = screenContext({ screen: "configuracoes" });
const OFFLINE = () => new TypeError("offline");
const DOWN = () => json({ error: "unavailable" }, 503);
const WHOAMI = "/api/whoami";

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

function retryOf(root: FakeElement) {
  return buttons(root, "Tentar de novo").find(
    (button) => !button.hasAttribute("hidden")
  );
}

const headingsOf = (root: FakeElement) =>
  allElements(root).filter((element) => element.tagName === "h2");

describe("Tentar de novo na abertura", () => {
  it("shows right after the notice when the identification fails without network", async () => {
    const { calls, operator, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      SETTINGS
    );
    expect(calls.map((call) => call.path)).toEqual([WHOAMI]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    const retry = retryOf(root);
    expect(retry?.getAttribute("class")).toBe("secondary");
    expect(root.children.indexOf(retry as FakeElement)).toBe(1);
    expect(operator.textContent).toBe("");
    expect(headingsOf(root)).toEqual([]);
  });
});

describe("o botão repete só a leitura da identificação", () => {
  it("reads whoami once, mounts the screen once, fills the operator, hides the button and focuses the title", async () => {
    const { calls, document, operator, queue, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      SETTINGS
    );
    queue.push(json(OWNER));
    retryOf(root)?.click();
    await flush();
    expect(calls.map((call) => call.path)).toEqual([WHOAMI, WHOAMI]);
    expect(operator.textContent).toBe("dona@polaris.example");
    expect(retryOf(root)).toBeUndefined();
    expect(alertOf(root)).toBeUndefined();
    const titles = headingsOf(root);
    expect(titles.length).toBeGreaterThan(0);
    expect(titles[0]?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(titles[0]);
    expect(visibleText(root)).not.toContain(PROBLEM_TEXT.network);
  });

  it("keeps the button, with the focus on the notice, when the second read fails too", async () => {
    const { calls, document, queue, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      SETTINGS
    );
    queue.push(DOWN());
    retryOf(root)?.click();
    await flush();
    expect(calls).toHaveLength(2);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alertOf(root));
    expect(retryOf(root)).toBeDefined();
    expect(retryOf(root)?.getAttribute("aria-disabled")).toBe("false");
    expect(headingsOf(root)).toEqual([]);
  });

  it("stays on the page while reading, and two taps during the read make one request", async () => {
    const second = held();
    const { calls, queue, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      SETTINGS
    );
    queue.push(second.answer as never);
    const button = retryOf(root);
    button?.click();
    await flush();
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(retryOf(root)).toBe(button);
    button?.click();
    button?.click();
    await flush();
    expect(calls).toHaveLength(2);
    second.release(json(OWNER));
    await flush();
    expect(calls).toHaveLength(2);
    expect(retryOf(root)).toBeUndefined();
    expect(headingsOf(root).length).toBeGreaterThan(0);
  });

  it("can be used again after a failure that came while the first tap was reading", async () => {
    const { calls, queue, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      SETTINGS
    );
    queue.push(DOWN(), json(OWNER));
    retryOf(root)?.click();
    await flush();
    retryOf(root)?.click();
    await flush();
    expect(calls).toHaveLength(3);
    expect(retryOf(root)).toBeUndefined();
  });
});

describe("quando o botão não aparece", () => {
  it.each([
    ["forbidden", json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
    ["session (redirect)", accessRedirect(), PROBLEM_TEXT.session],
    [
      "session (401)",
      json({ error: "unauthenticated" }, 401),
      PROBLEM_TEXT.session,
    ],
  ])("does not show for %s", async (_name, answer, text) => {
    const { root } = await mount([], answer, undefined, SETTINGS);
    expect(alertOf(root)?.textContent).toBe(text);
    expect(retryOf(root)).toBeUndefined();
  });

  it("does not show for an unknown screen, even if the identification failed", async () => {
    const { root } = await mount(
      [],
      OFFLINE(),
      undefined,
      screenContext({ screen: "nao-existe" })
    );
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(retryOf(root)).toBeUndefined();
  });

  it("does not show for an unknown screen when the identification works", async () => {
    const { root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext({ screen: "nao-existe" })
    );
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(retryOf(root)).toBeUndefined();
  });

  it("takes the button away when the read it asked for ends in a failure that reading does not fix", async () => {
    const { queue, root } = await mount([], OFFLINE(), undefined, SETTINGS);
    queue.push(json({ error: "forbidden" }, 403));
    retryOf(root)?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.forbidden);
    expect(retryOf(root)).toBeUndefined();
  });
});

describe("a abertura normal e a permissão depois do botão", () => {
  it("opens with one GET of whoami and without moving the focus", async () => {
    const { calls, document, root } = await mount(
      [],
      json(OWNER),
      undefined,
      SETTINGS
    );
    expect(calls.map((call) => call.path)).toEqual([WHOAMI]);
    expect(calls[0]?.init).toMatchObject({ method: "GET" });
    expect(document.activeElement).toBeNull();
    expect(retryOf(root)).toBeUndefined();
  });

  it("keeps saying 'Sem permissão para isto.' to who lacks the capability, after the button", async () => {
    const { calls, queue, root } = await mount(
      [],
      OFFLINE(),
      undefined,
      screenContext({ screen: "funil" })
    );
    queue.push(json({ ...OWNER, capabilities: ["organization:diagnose"] }));
    retryOf(root)?.click();
    await flush();
    expect(calls).toHaveLength(2);
    expect(visibleText(root)).toContain(PROBLEM_TEXT.forbidden);
    expect(retryOf(root)).toBeUndefined();
  });
});
