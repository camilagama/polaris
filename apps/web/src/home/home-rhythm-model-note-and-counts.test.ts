import { describe, expect, it } from "vitest";
import {
  isDailySeries,
  type RhythmDay,
  rhythmReading,
  rhythmReadingText,
  rhythmView,
} from "./home-rhythm-model";

const SUNDAY = "2026-10-25";

describe("o dia que é o melhor e também hoje", () => {
  const days: RhythmDay[] = [
    { date: SUNDAY, netSales: "50.00", salesCount: 2 },
  ];
  const view = rhythmView(days, 1);

  it("junta as duas marcas com ponto médio", () => {
    expect(view.best).toBe(view.today);
    expect(rhythmReading(view, view.today)?.note).toBe("melhor dia · hoje");
  });

  it("a linha do teclado separa as partes e as marcas com o mesmo ponto médio", () => {
    const reading = rhythmReading(view, view.today);

    expect(reading ? rhythmReadingText(reading) : null).toBe(
      "Domingo, 25/10 · R$ 50,00 · 2 vendas · melhor dia · hoje"
    );
  });
});

describe("a contagem de vendas de uma série lida", () => {
  const series = { count: [0], from: SUNDAY, net: ["0.00"] };

  it("aceita um número inteiro", () => {
    expect(isDailySeries({ ...series, count: [3] })).toBe(true);
  });

  it("recusa uma contagem com fração: 1,5 venda não existe", () => {
    expect(isDailySeries({ ...series, count: [1.5] })).toBe(false);
  });
});
