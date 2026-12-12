import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatePicker } from "@/ui/date-picker";
import { DateRangePicker } from "@/ui/date-range-picker";

/** The `size` of the pickers reaches the trigger button: a form field gets the field height and border, a bar keeps the plain outline button. */
const noop = () => undefined;
const BUTTON = /<button[^>]*data-slot="popover-trigger"[^>]*>/;
const CLASS_ATTRIBUTE = /\sclass="([^"]*)"/;
const classesOf = (markup: string) =>
  (CLASS_ATTRIBUTE.exec(BUTTON.exec(markup)?.[0] ?? "")?.[1] ?? "").split(" ");

const single = (size?: "default" | "field") =>
  renderToStaticMarkup(
    <DatePicker
      error
      label="Data"
      onValueChange={noop}
      size={size}
      today="2026-10-24"
      value={null}
    />
  );
const range = (size?: "default" | "field") =>
  renderToStaticMarkup(
    <DateRangePicker
      error="Escolha o período"
      label="Período"
      onValueChange={noop}
      size={size}
      today="2026-10-24"
      value={null}
    />
  );

describe.each([
  ["DatePicker", single],
  ["DateRangePicker", range],
])("%s: size do gatilho", (_name, render) => {
  it('"field": altura de campo no toque e borda de campo', () => {
    const classes = classesOf(render("field"));
    expect(classes).toContain("touch:h-11");
    expect(classes).toContain("border-input");
    expect(classes).not.toContain("border-border");
  });

  it("padrão: o botão comum, sem altura nem borda de campo", () => {
    for (const markup of [render(), render("default")]) {
      const classes = classesOf(markup);
      expect(classes).not.toContain("touch:h-11");
      expect(classes).not.toContain("border-input");
      expect(classes).toContain("border-border");
    }
  });

  it('"field" com erro: o aria-invalid segue no botão, e a borda vermelha vem dele', () => {
    const classes = classesOf(render("field"));
    expect(BUTTON.exec(render("field"))?.[0]).toContain('aria-invalid="true"');
    expect(classes).toContain("aria-invalid:border-destructive");
  });
});
