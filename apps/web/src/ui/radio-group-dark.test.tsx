import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RadioGroup, RadioGroupItem } from "@/ui/radio-group";

describe("o rádio no tema escuro", () => {
  it("não marcado tem fundo transparente e a borda do campo; marcado, o fundo da tinta", () => {
    const html = renderToStaticMarkup(
      <RadioGroup value="a">
        <RadioGroupItem value="a" />
        <RadioGroupItem value="b" />
      </RadioGroup>
    );
    const items = html.match(/<span[^>]*data-slot="radio-group-item"[^>]*>/g);
    expect(items).toHaveLength(2);
    for (const item of items ?? []) {
      expect(item).toContain("border-input");
      expect(item).toContain("dark:bg-transparent");
      expect(item).toContain("dark:data-checked:bg-primary");
      expect(item).not.toContain("dark:bg-input");
    }
  });
});
