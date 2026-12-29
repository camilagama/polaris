// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanCard } from "./plan-card";

const barWidth = (share: number) =>
  new DOMParser()
    .parseFromString(
      renderToStaticMarkup(
        <PlanCard
          art={false}
          buttonLabel="Conhecer o Pro"
          href="/assinatura"
          pitch="O que o Pro dá."
          usage={{ share, text: "O uso por escrito." }}
        />
      ),
      "text/html"
    )
    .querySelector<HTMLElement>("[data-plan-card-bar] > span")?.style.width;

describe("a barra de uso do cartão do plano", () => {
  it("fica vazia, e não negativa, com uma fração abaixo de zero", () => {
    expect(barWidth(-0.5)).toBe("0%");
  });
});
