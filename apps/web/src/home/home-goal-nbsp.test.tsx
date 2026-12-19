import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Popover, PopoverDescription } from "../ui/popover";
import { GoalBlock } from "./home-goal";

const active: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  organizationId: "org",
  paused: false,
  progress: {
    percent: "10.00",
    periodEnded: false,
    reached: false,
    value: "500.00",
  },
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
};

const noRetry = () => undefined;

const NO_SALES_LINE =
  /<p[^>]*data-goal-projection="sem-venda"[^>]*>([^<]*)<\/p>/;
const DESCRIPTION_TAG = /<[a-z]+[^>]*data-slot="popover-description"[^>]*>/;
const CLASS_ATTRIBUTE = /class="([^"]*)"/;

describe("palavra sozinha na última linha, no Início", () => {
  it("a explicação do (i) quebra equilibrada: o PopoverDescription traz text-pretty", () => {
    const html = renderToStaticMarkup(
      <Popover>
        <PopoverDescription>Sobre a meta.</PopoverDescription>
      </Popover>
    );
    const tag = DESCRIPTION_TAG.exec(html)?.[0] ?? "";
    const classes = CLASS_ATTRIBUTE.exec(tag)?.[1]?.split(" ") ?? [];
    expect(classes).toContain("text-pretty");
  });

  it("a linha sem vendas do cartão Meta liga 'para' a 'estimar.' com espaço sem quebra", () => {
    const html = renderToStaticMarkup(
      <GoalBlock
        block={{ data: [active], status: "ready" }}
        onRetry={noRetry}
        projection={{ kind: "no_sales" }}
        today="2026-11-11"
        view={{ goal: active, kind: "active", others: 0 }}
      />
    );
    expect(NO_SALES_LINE.exec(html)?.[1]).toContain("para\u00a0estimar.");
  });
});
