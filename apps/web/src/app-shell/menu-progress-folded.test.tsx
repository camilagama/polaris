// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SidebarProvider } from "@/ui/sidebar";
import { MenuProgress, PlanCard } from "./menu-progress";

const STEPS = /^Primeiros passos/;
const TRIAL = /^Teste grátis/;
const FREE = /^Plano Free/;

/** The part of the ring's circle that is drawn, from 0 to 1. */
function filled(): number {
  const arc = document.querySelector<SVGElement>("[data-progress-arc]");
  const length = Number(arc?.getAttribute("stroke-dasharray"));
  return 1 - Number.parseFloat(arc?.style.strokeDashoffset ?? "") / length;
}

/** The text of the tooltip the folded column opens for this link. */
async function tooltipOf(name: RegExp): Promise<string | null> {
  const link = screen.getByRole("link", { name });
  act(() => {
    link.focus();
    fireEvent.focus(link);
  });
  const tip = await screen.findByText(
    (_text, node) => node?.getAttribute("data-slot") === "tooltip-content"
  );
  return tip.textContent;
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("sidebar_state", "false");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("o pé do menu com a barra lateral dobrada", () => {
  it.each([1, 2])("o anel enche %i de 3", (done) => {
    render(
      <SidebarProvider>
        <MenuProgress chargeDay={null} firstSteps={done} />
      </SidebarProvider>
    );
    expect(filled()).toBeCloseTo(done / 3);
  });

  it("a dica dos primeiros passos conta quantos de quantos", async () => {
    render(
      <SidebarProvider>
        <MenuProgress chargeDay={null} firstSteps={2} />
      </SidebarProvider>
    );
    expect(await tooltipOf(STEPS)).toBe("Primeiros passos · 2 de 3");
  });

  it("a dica do teste grátis diz o dia da primeira cobrança", async () => {
    render(
      <SidebarProvider>
        <MenuProgress chargeDay="10/11" firstSteps={null} />
      </SidebarProvider>
    );
    expect(await tooltipOf(TRIAL)).toBe("Teste grátis · 1ª cobrança em 10/11");
  });

  it("a dica do plano Free diz o uso", async () => {
    render(
      <SidebarProvider>
        <PlanCard view={{ usage: { max: 50, used: 12 } }} />
      </SidebarProvider>
    );
    expect(await tooltipOf(FREE)).toBe("Plano Free · 12 de 50 variantes");
  });
});
