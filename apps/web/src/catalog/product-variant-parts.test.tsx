import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  VariantFieldRow,
  VariantSaveForm,
  VariantSaveNotice,
  VariantSection,
} from "./product-variant-parts";

/**
 * How a save of the SKU or of the list price is said (drawn without a browser): an error is an alert with text and
 * icon, a conflict is an alert with the way out, and success is a polite status.
 */
const DISABLED_ATTRIBUTE = / disabled=/;
const HELP_PARAGRAPH = /<p class="([^"]*)">Uma frase de apoio\.<\/p>/;
const noop = () => undefined;
const draw = (outcome: Parameters<typeof VariantSaveNotice>[0]["outcome"]) =>
  renderToStaticMarkup(<VariantSaveNotice onReload={noop} outcome={outcome} />);

describe("VariantSaveNotice", () => {
  it("draws nothing without an outcome", () => {
    expect(draw(null)).toBe("");
  });

  it("says a failed save as an alert with the text and an icon", () => {
    const markup = draw({
      kind: "error",
      text: "Não foi possível salvar as variantes. Tente novamente.",
    });
    expect(markup).toContain('role="alert"');
    expect(markup).toContain(
      "Não foi possível salvar as variantes. Tente novamente."
    );
    expect(markup).toContain("<svg");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain('role="status"');
    expect(markup).not.toContain("Atualizar variantes");
  });

  it("says a conflict as an alert with the button that reads the variants again", () => {
    const markup = draw({ kind: "conflict", text: "O produto mudou." });
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("O produto mudou.");
    expect(markup).toContain("Atualizar variantes");
  });

  it("puts the conflict button under the sentence as an outline button, not an inline link", () => {
    const markup = draw({ kind: "conflict", text: "O produto mudou." });
    expect(markup).toContain("grid justify-items-start gap-2");
    expect(markup).not.toContain("flex-wrap");
    expect(markup.indexOf("O produto mudou.")).toBeLessThan(
      markup.indexOf("Atualizar variantes")
    );
    const button = markup.slice(markup.indexOf("<button"));
    expect(button).toContain("border");
    expect(button).not.toContain("underline");
  });

  it("draws the conflict as ResultAlert: the circle of an error and a sentence that breaks at any point", () => {
    const markup = draw({ kind: "conflict", text: "O produto mudou." });
    expect(markup).toContain("lucide-circle-alert");
    expect(markup).not.toContain("lucide-triangle-alert");
    expect(markup).toContain("[overflow-wrap:anywhere]");
  });

  it("says a saved value as a status, not an alert", () => {
    const markup = draw({ kind: "saved", text: "SKU salvo." });
    expect(markup).toContain('role="status"');
    expect(markup).toContain("SKU salvo.");
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain("Atualizar variantes");
  });
});

describe("VariantFieldRow", () => {
  const row = (live?: "assertive" | "polite") =>
    renderToStaticMarkup(
      <VariantFieldRow
        error={{ id: "sku-error", live, text: "Use até 64 caracteres." }}
      >
        <input aria-describedby="sku-error" aria-invalid="true" />
      </VariantFieldRow>
    );

  it("says a refusal of the server as an alert", () => {
    const markup = row();
    expect(markup).toContain('role="alert"');
    expect(markup).not.toContain('role="status"');
  });

  it("says a count over the limit as a polite status, keeping the id the field points to", () => {
    const markup = row("polite");
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain('id="sku-error"');
    expect(markup).toContain('aria-describedby="sku-error"');
  });

  it("draws the message under the field, in the row of that variant", () => {
    const markup = row();
    expect(markup.indexOf("<input")).toBeLessThan(
      markup.indexOf("Use até 64 caracteres.")
    );
  });
});

describe("VariantSaveForm", () => {
  const form = (blockedBy?: string) =>
    renderToStaticMarkup(
      <VariantSaveForm
        blockedBy={blockedBy}
        buttonLabel="Salvar SKUs"
        disabled={false}
        onSubmit={noop}
      >
        <input />
        <input />
      </VariantSaveForm>
    );

  it("has one button for the whole list, after the fields, as the outline small button", () => {
    const markup = form();
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(markup.indexOf("<button")).toBeGreaterThan(
      markup.lastIndexOf("<input")
    );
    expect(markup).toContain("Salvar SKUs");
    expect(markup).toContain("h-ctl-sm");
    expect(markup).toContain('type="submit"');
  });

  it("with a value that cannot be saved, stays reachable (aria-disabled, never disabled) and reads that field's message", () => {
    const markup = form("sku-error");
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('aria-describedby="sku-error"');
    expect(markup).not.toMatch(DISABLED_ATTRIBUTE);
  });

  it("without a blocker it has no aria-disabled and no aria-describedby", () => {
    const markup = form();
    expect(markup).not.toContain('aria-disabled="');
    expect(markup).not.toContain('aria-describedby="');
  });
});

describe("VariantSection", () => {
  it("a frase de apoio usa text-pretty para a última linha não ficar com uma palavra só", () => {
    const html = renderToStaticMarkup(
      <VariantSection help="Uma frase de apoio." id="sec" title="Título">
        <span />
      </VariantSection>
    );
    const classes = html.match(HELP_PARAGRAPH)?.[1]?.split(" ");
    expect(classes).toContain("text-pretty");
    expect(classes).toContain("text-support");
  });
});
