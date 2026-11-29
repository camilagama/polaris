// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PixWaiting } from "./subscription-waiting";

const none = () => undefined;

afterEach(cleanup);

describe("a página de pagamento da espera do Pix", () => {
  it("o nome de cada link Abrir a página de pagamento termina em (abre em outra aba)", () => {
    render(
      <PixWaiting
        handoff={{ emv: "000201", url: "https://pagamento.exemplo/abc" }}
        onChooseAgain={none}
        onReread={none}
        waitedOut={false}
      />
    );
    const links = screen.getAllByRole("link", {
      hidden: true,
      name: "Abrir a página de pagamento (abre em outra aba)",
    });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });
});
