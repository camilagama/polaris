import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatePicker } from "@/ui/date-picker";
import { DateRangePicker } from "@/ui/date-range-picker";

const TRIGGER = /<button[^>]*>/;
const CLASSES = /class="([^"]*)"/;
const TODAY = "2026-10-14";
const ignore = () => undefined;

type Size = "default" | "field";

const classesOf = (markup: string) =>
  (markup.match(TRIGGER)?.[0].match(CLASSES)?.[1] ?? "").split(" ");

const PIECES = [
  {
    name: "a data",
    render: (size: Size, chosen: boolean) =>
      renderToStaticMarkup(
        <DatePicker
          label="Data da despesa"
          onValueChange={ignore}
          size={size}
          today={TODAY}
          value={chosen ? TODAY : null}
        />
      ),
  },
  {
    name: "o período",
    render: (size: Size, chosen: boolean) =>
      renderToStaticMarkup(
        <DateRangePicker
          label="Período da meta"
          onValueChange={ignore}
          size={size}
          today={TODAY}
          value={chosen ? { from: "2026-10-01", to: TODAY } : null}
        />
      ),
  },
];

describe.each(PIECES)("a letra de toque: $name", ({ render }) => {
  it.each([true, false])(
    "no campo de formulário é de 16 px com toque e de 14 no mouse (com data escolhida: %s)",
    (chosen) => {
      const classes = classesOf(render("field", chosen));
      expect(classes).toContain("touch:text-base");
      expect(classes).toContain("text-sm");
      expect(classes).not.toContain("text-base");
    }
  );

  it.each([true, false])(
    "fora do campo o botão continua como está (com data escolhida: %s)",
    (chosen) => {
      const classes = classesOf(render("default", chosen));
      expect(classes).toContain("text-sm");
      expect(classes).not.toContain("touch:text-base");
    }
  );
});
