import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";

const SPACES = /\s+/;
const CLASS_ATTRIBUTE = /class="([^"]*)"/;

const classesOf = (html: string) =>
  (CLASS_ATTRIBUTE.exec(html)?.[1] ?? "").split(SPACES);

describe('Button size="field"', () => {
  it("has the height of a text field with a mouse and with touch, so a button in the field's row lines up", () => {
    const button = classesOf(
      renderToStaticMarkup(<Button size="field">Copiar</Button>)
    );
    const field = classesOf(renderToStaticMarkup(<Input aria-label="x" />));
    for (const height of ["h-ctl-md", "touch:h-11"]) {
      expect(field).toContain(height);
      expect(button).toContain(height);
    }
  });

  it("is left out of the default button, which keeps the touch height of its role", () => {
    const button = classesOf(renderToStaticMarkup(<Button>Cancelar</Button>));
    expect(button).toContain("h-ctl-md");
    expect(button).not.toContain("touch:h-11");
  });
});
