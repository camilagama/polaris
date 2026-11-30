// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PanelBody } from "./closed-store-page";

const noop = () => undefined;
const render = (status: "acceptance" | "loading" | "session") =>
  renderToStaticMarkup(
    <PanelBody
      justClosed={false}
      load={{ status }}
      online
      onRefresh={noop}
      reading={false}
    />
  );

describe("the Loja encerrada panel while the first read is on its way", () => {
  it.each(["loading", "session", "acceptance"] as const)(
    "draws the title and the skeleton card, with the phrase only for the screen reader (%s)",
    (status) => {
      const html = render(status);
      expect(html).toContain("<h1");
      expect(html).toContain(">Loja encerrada</h1>");
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-busy="true"');
      const phrase = [
        ...new DOMParser()
          .parseFromString(html, "text/html")
          .body.querySelectorAll("p"),
      ].filter((line) => line.textContent === "Carregando…");
      expect(phrase).toHaveLength(1);
      expect(phrase[0]?.classList.contains("sr-only")).toBe(true);
      expect(phrase[0]?.closest("[aria-hidden]")).toBeNull();
      expect(html).toContain('data-slot="skeleton"');
    }
  );
});
