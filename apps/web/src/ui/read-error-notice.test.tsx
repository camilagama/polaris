import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReadErrorNotice } from "./read-error-notice";

const SENTENCE = "Não foi possível carregar a lista.";
const DISABLED_BUTTON = /<button[^>]*\sdisabled(?=[\s=>])/;
const ARIA_DISABLED_BUTTON = /<button[^>]*\saria-disabled="true"/;
const HIDDEN_ICON = /<svg[^>]*aria-hidden="true"/;
const retry = () => undefined;

const render = (props: Partial<Parameters<typeof ReadErrorNotice>[0]> = {}) =>
  renderToStaticMarkup(
    <ReadErrorNotice message={SENTENCE} onRetry={retry} {...props} />
  );

describe("ReadErrorNotice", () => {
  it("is the destructive alert with the circle icon, hidden from the reader, before the sentence", () => {
    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).toContain("lucide-circle-alert");
    expect(html).not.toContain("lucide-triangle-alert");
    expect(html).toMatch(HIDDEN_ICON);
    expect(html.indexOf("<svg")).toBeLessThan(html.indexOf(SENTENCE));
  });

  it("puts the sentence and then the button in a grid that keeps the button to the left", () => {
    const html = render();
    expect(html).toContain("grid justify-items-start gap-2");
    expect(html.indexOf(SENTENCE)).toBeLessThan(
      html.indexOf("Tentar novamente")
    );
  });

  it("gives the sentence alone an id, not the retry button, only when asked", () => {
    expect(render({ messageId: "why" })).toContain(
      `<span id="why">${SENTENCE}</span>`
    );
    expect(render()).not.toContain("<span");
  });

  it("drops the closing ask, since the button is the way to try again, and keeps one inside the sentence", () => {
    const html = render({ message: "Sem rede. Tente novamente." });
    expect(html).toContain("Sem rede.<");
    expect(html).not.toContain("Tente novamente.");
    expect(render({ message: "Tente novamente depois de entrar." })).toContain(
      "Tente novamente depois de entrar."
    );
  });

  it("disables the button while busy and leaves it enabled otherwise", () => {
    const busy = render({ busy: true });
    expect(busy).toMatch(ARIA_DISABLED_BUTTON);
    expect(busy).not.toMatch(DISABLED_BUTTON);
    const idle = render();
    expect(idle).not.toMatch(ARIA_DISABLED_BUTTON);
    expect(idle).not.toMatch(DISABLED_BUTTON);
  });

  it("takes tone warning: the warning alert with the triangle, the rest the same", () => {
    const html = render({ tone: "warning" });
    expect(html).toContain("lucide-triangle-alert");
    expect(html).not.toContain("lucide-circle-alert");
    expect(html).toContain("grid justify-items-start gap-2");
    expect(html).toContain("Tentar novamente");
  });
});
