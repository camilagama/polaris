import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "../dashboard/goal-card";
import { formatBrlAmount, formatBrlCents } from "../lib/format";
import { AttentionBlock, attentionLinesOf } from "./home-attention";
import { TopProductsBlock } from "./home-figures";
import type { Block } from "./use-home";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const TAG = /<[^>]*>/g;
const BLANKS = /\s+/g;
const text = (html: string) =>
  html.replace(TAG, " ").replace(BLANKS, " ").trim();
const MONO = /\bfont-mono\b/;
const PROGRESS = /<div[^>]*data-slot="progress"[\s\S]*?<\/div>/;
const META = /data-top-meta[\s\S]*?<\/li>/;

describe("um sinal só nos valores negativos", () => {
  it("o formatador escreve o menos tipográfico (U+2212), nunca o hífen", () => {
    expect(formatBrlAmount("-6.35")).toBe("−R$ 6,35");
    expect(formatBrlCents("-1.005")).toBe("−R$ 1,01");
    expect(formatBrlAmount("-99640.35")).toBe("−R$ 99.640,35");
  });

  it("valor positivo e zero não levam sinal", () => {
    expect(formatBrlAmount("6.35")).toBe("R$ 6,35");
    expect(formatBrlAmount("0")).toBe("R$ 0,00");
    expect(formatBrlCents("-0.001")).toBe("R$ 0,00");
  });

  it("nenhum valor negativo sai com hífen", () => {
    for (const amount of ["-0.01", "-12.30", "-1234567.89"]) {
      expect(formatBrlAmount(amount)).not.toContain("-");
      expect(formatBrlCents(amount)).not.toContain("-");
    }
  });
});

describe("Metas: a linha de progresso em Geist", () => {
  const goal: GoalReadModel = {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-11-30",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: {
      percent: "12.2",
      periodEnded: false,
      reached: false,
      value: "245.00",
    },
    settledAt: null,
    startsOn: "2026-11-01",
    status: "active",
    target: "2000.00",
    updatedAt: "2026-11-01T12:00:00.000Z",
    version: 1,
  };
  const onDone = () => Promise.resolve("ok" as const);
  const html = renderToStaticMarkup(
    <ActiveGoalCard
      busyKey={null}
      goal={goal}
      onCancel={onDone}
      onSave={onDone}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-10"
    />
  );
  const progress = PROGRESS.exec(html)?.[0];

  it("o valor, o 'de' e o alvo são uma linha só, e o percentual fecha a outra ponta", () => {
    expect(text(progress ?? "")).toContain("R$ 245,00 de R$ 2.000,00 12,2%");
  });

  it("nada da linha está em Geist Mono, e o valor tem peso maior que o alvo", () => {
    expect(progress).not.toMatch(MONO);
    expect(progress).not.toContain("data-figure");
    expect(progress).toContain("font-semibold");
  });
});

describe("Início: Precisa de ação com uma linha só", () => {
  const stock = (cost: number, empty: number): Block<never> =>
    ({
      data: {
        unknownCost: { count: cost, more: false },
        withoutStock: { count: empty, more: false },
      },
      status: "ready",
    }) as unknown as Block<never>;
  const render = (cost: number, empty: number) =>
    renderToStaticMarkup(
      <AttentionBlock
        lines={attentionLinesOf({
          refused: 0,
          soldWithoutCost: 3,
          stock: stock(cost, empty),
        })}
      />
    );

  it("uma linha é uma faixa: sem moldura, sem título, com o aviso à esquerda e o nome da região", () => {
    const html = render(0, 3);
    expect(html).toContain("data-attention-strip");
    expect(html).toContain('aria-label="Precisa de ação"');
    expect(html).toContain('role="region"');
    expect(html).not.toContain("<h2");
    expect(html).not.toContain("card-frame");
    expect(html).toContain('data-block="plain"');
    expect(text(html)).toBe("3 variantes sem saldo");
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('data-attention-tone="warning"');
  });

  it("duas ou mais linhas continuam sendo o bloco com título", () => {
    const html = render(1, 3);
    expect(html).not.toContain("data-attention-strip");
    expect(html).toContain('aria-labelledby="home-attention"');
    expect(html).toContain("Precisa de ação");
  });
});

describe("Início: Mais vendidos com um produto", () => {
  const one = [
    {
      coverAssetId: null,
      deleted: false,
      name: "Camiseta básica",
      netSales: "900.00",
      productId: "0199c2d0-0000-7000-8000-0000000000b1",
      quantity: 9,
    },
  ];
  const html = renderToStaticMarkup(
    <TopProductsBlock products={one} salesCount={9} />
  );

  it("não desenha a barra: não há nada a comparar", () => {
    expect(html).not.toContain("data-top-bar");
    expect(html).not.toContain("data-top-track");
  });

  it("valor e unidades numa linha só, em Geist, com o valor em peso médio", () => {
    const meta = META.exec(html)?.[0];
    expect(text(meta ?? "")).toContain("R$ 900,00 · 9 un.");
    expect(meta).not.toMatch(MONO);
    expect(meta).toContain("font-medium");
  });

  it("com dois produtos a barra volta", () => {
    const two = [
      ...one,
      {
        ...one[0],
        name: "Boné",
        productId: "0199c2d0-0000-7000-8000-0000000000b2",
      },
    ] as typeof one;
    expect(
      renderToStaticMarkup(<TopProductsBlock products={two} salesCount={9} />)
    ).toContain("data-top-bar");
  });
});
