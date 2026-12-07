// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_READ_TEXT } from "@/lib/read-wait-text";
import { Block } from "./block";
import { LoadingBlock } from "./loading-block";

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, "text/html").body;
}

/** The label is on screen when it sits in an element that is neither `sr-only` nor hidden from the reader. */
function labelIsVisible(host: HTMLElement, label: string): boolean {
  return [...host.querySelectorAll("p")].some(
    (line) =>
      line.textContent === label &&
      !line.classList.contains("sr-only") &&
      line.closest("[aria-hidden]") === null
  );
}

describe("LoadingBlock", () => {
  it("is a plain block that announces the wait: role status and aria-busy", () => {
    const status = parse(
      renderToStaticMarkup(<LoadingBlock label="Carregando seus aparelhos…" />)
    ).querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.getAttribute("aria-busy")).toBe("true");
  });

  it("says the label only for the screen reader, still in the DOM and not hidden from it", () => {
    const host = parse(
      renderToStaticMarkup(<LoadingBlock label="Carregando seus aparelhos…" />)
    );
    const line = host.querySelector("p");
    expect(line?.textContent).toBe("Carregando seus aparelhos…");
    expect(line?.classList.contains("sr-only")).toBe(true);
    expect(line?.closest("[aria-hidden]")).toBeNull();
    expect(labelIsVisible(host, "Carregando seus aparelhos…")).toBe(false);
  });

  it("draws three skeleton rows hidden from the screen reader by default", () => {
    const host = parse(renderToStaticMarkup(<LoadingBlock label="x" />));
    const rows = host.querySelectorAll('[aria-hidden="true"]');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);
    }
  });

  it("draws as many rows as asked", () => {
    const host = parse(
      renderToStaticMarkup(<LoadingBlock label="x" rows={5} />)
    );
    expect(host.querySelectorAll('[aria-hidden="true"]')).toHaveLength(5);
  });

  it("rejects a visible label (planted control: the same markup without sr-only)", () => {
    const visible = parse(
      renderToStaticMarkup(
        <Block aria-busy="true" role="status" variant="plain">
          <p className="text-center text-muted-foreground">Carregando…</p>
        </Block>
      )
    );
    expect(labelIsVisible(visible, "Carregando…")).toBe(true);
  });
});

describe("LoadingBlock: the line of a read that takes long", () => {
  let host: HTMLElement;
  let root: Root;

  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  function show(node: React.ReactNode) {
    act(() => root.render(node));
  }

  function advance(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  }

  function slowLine(): HTMLElement | null {
    return host.querySelector('[data-slot="slow-read-line"]');
  }

  /** What a card says on the screen for the slow read: the text of the status that is not the screen reader's own line. */
  function phraseOnScreen(): boolean {
    return (host.querySelector('[role="status"]')?.textContent ?? "").includes(
      SLOW_READ_TEXT
    );
  }

  it("has the line from the first paint, empty, one support line tall", () => {
    show(<LoadingBlock label="Carregando venda…" />);
    const line = slowLine();
    expect(line).not.toBeNull();
    expect(line?.textContent).toBe("");
    expect(line?.className).toContain("min-h-4.5");
    expect(line?.className).toContain("text-support");
    expect(line?.className).toContain("-mt-(--card-spacing)");
    expect(line?.closest("[aria-hidden]")).toBeNull();
  });

  it("stays empty until 3 s and says the phrase at 3 s, in the same line that was there", () => {
    show(<LoadingBlock label="Carregando venda…" />);
    const line = slowLine();
    const classBefore = line?.className;
    advance(2999);
    expect(slowLine()).toBe(line);
    expect(line?.textContent).toBe("");
    expect(phraseOnScreen()).toBe(false);

    advance(1);
    expect(slowLine()).toBe(line);
    expect(line?.textContent).toBe(SLOW_READ_TEXT);
    expect(line?.className).toBe(classBefore);
    expect(phraseOnScreen()).toBe(true);
  });

  it("says the phrase once, by the status of the card, and keeps the line of the screen reader", () => {
    show(<LoadingBlock label="Carregando venda…" />);
    advance(3000);
    const statuses = host.querySelectorAll('[role="status"]');
    expect(statuses).toHaveLength(1);
    const [card] = statuses;
    expect(card?.getAttribute("aria-busy")).toBe("true");
    expect(card?.contains(slowLine())).toBe(true);
    expect(slowLine()?.querySelector("[role]")).toBeNull();
    expect(card?.querySelector("p.sr-only")?.textContent).toBe(
      "Carregando venda…"
    );
    expect(card?.textContent?.split(SLOW_READ_TEXT)).toHaveLength(2);
  });

  it("counts the 3 s again for the next card that waits", () => {
    show(<LoadingBlock label="Carregando venda…" />);
    advance(3000);
    show(null);
    show(<LoadingBlock label="Carregando venda…" />);
    expect(slowLine()?.textContent).toBe("");
    advance(2999);
    expect(slowLine()?.textContent).toBe("");
    advance(1);
    expect(slowLine()?.textContent).toBe(SLOW_READ_TEXT);
  });

  it("rejects a card without the note (planted control: the same card, no SlowReadNote, never says it)", () => {
    show(
      <Block aria-busy="true" role="status" variant="plain">
        <p className="sr-only">Carregando venda…</p>
        <div aria-hidden="true" className="grid gap-1.5" />
        <div data-slot="slow-read-line" />
      </Block>
    );
    advance(10_000);
    expect(phraseOnScreen()).toBe(false);
  });
});
