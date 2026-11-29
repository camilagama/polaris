// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Block } from "./block";
import { LoadingBlock } from "./loading-block";
import { Skeleton } from "./skeleton";

function parse(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  return host;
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

  it("is the same markup as the loading card of the sale detail", () => {
    const detailCard = (
      <Block aria-busy="true" role="status" variant="plain">
        <p className="sr-only">Carregando venda…</p>
        {[0, 1, 2].map((row) => (
          <div aria-hidden="true" className="grid gap-1.5" key={row}>
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ))}
      </Block>
    );
    expect(
      renderToStaticMarkup(<LoadingBlock label="Carregando venda…" />)
    ).toBe(renderToStaticMarkup(detailCard));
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
