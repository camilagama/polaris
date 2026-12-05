// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleNoticeRegion } = await import("./sale-notice-region");
const { SummaryPanel } = await import("./sale-summary-panel");
const { idleSubmission } = await import("./sale-form-model");

const noop = () => undefined;
const FIX_FIELDS = /Corrija \d campos? para confirmar\./;

const renderSummary = (errors: Record<string, string>, showRequired = true) =>
  render(
    <SummaryPanel
      errors={errors}
      evaluation={
        {
          dateText: "agora",
          errors,
          feePreview: null,
          methodText: "Pix",
          occurredAtOverride: null,
          profileText: "",
          split: null,
          summary: null,
        } as unknown as Parameters<typeof SummaryPanel>[0]["evaluation"]
      }
      offline={false}
      onDiscardCancel={noop}
      onDiscardConfirm={noop}
      onDiscardRequest={noop}
      onKeepOnDevice={undefined}
      onRefresh={noop}
      showRequired={showRequired}
      submission={idleSubmission}
      summary={null}
    />
  );

const HIDDEN = /hidden/;
const REGION_WITH_ALERT = /^<div aria-live="polite"[^>]*><div[^>]*>/;
const WRAP = "[overflow-wrap:anywhere]";
const LONG_WORD = "A".repeat(80);

afterEach(cleanup);

describe("SaleNoticeRegion", () => {
  it("is in the tree before the notice, as a live region that is not display:none", () => {
    const html = renderToStaticMarkup(<SaleNoticeRegion notice={null} />);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("></div>");
    expect(html).not.toMatch(HIDDEN);
  });

  it("holds the notice inside the same region", () => {
    const html = renderToStaticMarkup(
      <SaleNoticeRegion notice={{ message: "Venda cancelada.", ok: true }} />
    );
    expect(html).toMatch(REGION_WITH_ALERT);
    expect(html).toContain("Venda cancelada.");
  });

  it("draws a success in the ink of the page with the check", () => {
    render(
      <SaleNoticeRegion notice={{ message: "Venda cancelada.", ok: true }} />
    );
    const alert = screen.getByRole("status");
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.className).toContain("border-foreground/15");
    expect(alert.querySelector("svg.lucide-circle-check")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  });

  it("draws a refusal as a warning with the triangle, still a polite status", () => {
    render(
      <SaleNoticeRegion
        notice={{ message: "Não foi possível devolver.", ok: false }}
      />
    );
    const alert = screen.getByRole("status");
    expect(alert.className).toContain("bg-warning/10");
    expect(alert.className).not.toContain("border-foreground/15");
    expect(alert.querySelector("svg.lucide-triangle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-circle-check")).toBeNull();
  });

  it("gives the notice to the ref, focusable by script, inside the live region", () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <SaleNoticeRegion
        notice={{ message: "Venda cancelada.", ok: true }}
        noticeRef={ref}
      />
    );
    const alert = screen.getByRole("status");
    expect(ref.current).toBe(alert);
    expect(alert.getAttribute("tabindex")).toBe("-1");
    expect(alert.className).toContain("focus-ring");
    expect(container.firstElementChild?.getAttribute("aria-live")).toBe(
      "polite"
    );
    expect(container.firstElementChild?.contains(alert)).toBe(true);
  });

  it("breaks a sentence with no space at any point", () => {
    render(
      <SaleNoticeRegion
        notice={{ message: `Venda de ${LONG_WORD} cancelada.`, ok: true }}
      />
    );
    const description = screen
      .getByRole("status")
      .querySelector('[data-slot="alert-description"]');
    expect(description?.textContent).toContain(LONG_WORD);
    expect(description?.className).toContain(WRAP);
  });
});

describe('the one-sentence notice of the Resumo, "Corrija N campos"', () => {
  it.each([
    [{ a: "x" }, "Corrija 1 campo para confirmar."],
    [{ a: "x", b: "y" }, "Corrija 2 campos para confirmar."],
  ])("says %j as an error that interrupts, with the circle", (errors, text) => {
    renderSummary(errors);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe(text);
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  });

  it("stays out until the person tries to confirm", () => {
    renderSummary({ a: "x" }, false);
    expect(screen.queryByText(FIX_FIELDS)).toBeNull();
  });
});
