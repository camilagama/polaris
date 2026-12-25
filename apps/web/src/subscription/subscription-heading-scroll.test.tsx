// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { focusHeading, OFFER_TITLE_ID, ProTeaser } from "./subscription-parts";

const PLAN = {
  offer: {
    methods: ["card"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
} as BillingPlanView;

function heading() {
  const title = document.createElement("h2");
  title.id = OFFER_TITLE_ID;
  document.body.append(title);
  // happy-dom lays nothing out: what the page scrolls is only seen in what is asked of the browser
  const scrollIntoView = vi.fn();
  title.scrollIntoView = scrollIntoView;
  const focus = vi.spyOn(title, "focus");
  return { focus, scrollIntoView, title };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("a rolagem ao levar o foco a um título da Assinatura", () => {
  it("Ver o Pro leva o título da oferta ao topo da tela", () => {
    const { scrollIntoView } = heading();
    render(<ProTeaser plan={PLAN} />);

    fireEvent.click(screen.getByRole("button", { name: "Ver o Pro" }));

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("uma troca de estado leva o foco sem rolar a tela", () => {
    const { focus, scrollIntoView, title } = heading();

    focusHeading(OFFER_TITLE_ID, { scroll: false });

    expect(document.activeElement).toBe(title);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
