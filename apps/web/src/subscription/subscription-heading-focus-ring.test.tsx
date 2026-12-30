// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OfferCard } from "./subscription-offer";
import {
  focusHeading,
  OFFER_TITLE_ID,
  PIX_TITLE_ID,
} from "./subscription-parts";
import { PixWaiting } from "./subscription-waiting";

const PLAN = {
  offer: {
    methods: ["card"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  trialAvailable: false,
} as BillingPlanView;

const noop = () => undefined;

function renderOffer() {
  render(
    <OfferCard
      now={new Date("2026-11-20T15:00:00.000Z")}
      onEdit={noop}
      online
      onReread={noop}
      onStart={noop}
      organizationId="org_1"
      payerDefaults={{ email: "dono@loja.test", name: "Dono" }}
      pending={false}
      plan={PLAN}
      refusal={null}
    />
  );
}

function renderPixWaiting() {
  render(
    <PixWaiting
      handoff={{ emv: "000201", url: null }}
      onChooseAgain={noop}
      onReread={noop}
      waitedOut={false}
    />
  );
}

afterEach(cleanup);

describe.each([
  ["Plano Pro", 2, OFFER_TITLE_ID, renderOffer],
  ["Pix Automático", 3, PIX_TITLE_ID, renderPixWaiting],
])("o título %s, que recebe o foco", (name, level, id, show) => {
  const title = () => screen.getByRole("heading", { level, name });

  it("tem o contorno de quem recebe o foco", () => {
    show();

    expect(title().classList).toContain("focus-ring");
  });

  it("continua sendo o destino do foco, pelo mesmo id", () => {
    show();

    expect(focusHeading(id, { scroll: false })).toBe(true);
    expect(document.activeElement).toBe(title());
  });

  it("não vira parada do Tab", () => {
    show();
    focusHeading(id, { scroll: false });

    expect(title().getAttribute("tabindex")).toBe("-1");
  });
});

describe("o título Plano Pro, que o Ver o Pro leva ao topo", () => {
  it("guarda folga para o contorno não ficar sob o cabeçalho", () => {
    renderOffer();

    const row = screen
      .getByRole("heading", { level: 2, name: "Plano Pro" })
      .closest('[data-slot="block-header"]');

    expect(row?.classList).toContain("[&_h2]:scroll-mt-4");
  });
});
