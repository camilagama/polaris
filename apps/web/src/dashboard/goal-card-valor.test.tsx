import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SettledGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const settled: GoalReadModel = {
  achievedValue: "1620.00",
  createdAt: "2026-09-01T12:00:00.000Z",
  endsOn: "2026-09-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  organizationId: "org",
  paused: false,
  progress: null,
  settledAt: "2026-10-01T03:05:00.000Z",
  startsOn: "2026-09-01",
  status: "completed",
  target: "1500.00",
  updatedAt: "2026-10-01T03:05:00.000Z",
  version: 1,
};

const card = (goal: GoalReadModel) =>
  renderToStaticMarkup(
    <SettledGoalCard
      goal={goal}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-10"
    />
  );

const TAG = /<[^>]*>/;
const BLANKS = /\s+/;
const text = (html: string) =>
  html.split(TAG).join("").split(BLANKS).join(" ").trim();
const MONO = /\bfont-mono\b/;
const NOWRAP_END =
  /<span class="[^"]*\bwhitespace-nowrap\b[^"]*">((?:(?!<\/span>).)*)<\/span>\s*$/;
const ENDED_ON = /^Acabou em \d{2}\/\d{2}\/\d{4}\.$/;
const CANCELLED_ON = /^Cancelada em \d{2}\/\d{2}\/\d{4}\.$/;
const SENTENCE =
  /<p class="[^"]*text-support">(Meta batida.*?|Meta não atingida.*?|Faltou.*?|Valor da meta.*?)<\/p>/;

describe("a frase do resultado de uma meta encerrada", () => {
  it("meta atingida: os dois valores saem em Geist, em peso médio, sem vão", () => {
    const html = card(settled);
    const sentence = SENTENCE.exec(html)?.[1] ?? "";
    expect(text(sentence)).toContain(
      "Meta batida: R$ 1.620,00 de R$ 1.500,00."
    );
    expect(sentence).not.toMatch(MONO);
    expect(sentence.match(/font-medium/g)).toHaveLength(2);
  });

  it("meta não atingida e meta cancelada: a mesma face", () => {
    const missed = SENTENCE.exec(
      card({ ...settled, achievedValue: "900.00", status: "missed" })
    )?.[1];
    expect(text(missed ?? "")).toContain(
      "Faltou: R$ 600,00 de R$ 1.500,00. Acabou em "
    );
    expect(missed).not.toMatch(MONO);
    const cancelled = SENTENCE.exec(
      card({ ...settled, achievedValue: null, status: "cancelled" })
    )?.[1];
    expect(text(cancelled ?? "")).toContain("Valor da meta: R$ 1.500,00.");
    expect(cancelled).not.toMatch(MONO);
  });

  it("'Acabou em {data}.' fica num trecho sem quebra, com e sem o valor atingido", () => {
    for (const achievedValue of ["900.00", null]) {
      const html = card({ ...settled, achievedValue, status: "missed" });
      const sentence = SENTENCE.exec(html)?.[1] ?? "";
      const nowrap = NOWRAP_END.exec(sentence)?.[1] ?? "";
      expect(text(nowrap)).toMatch(ENDED_ON);
    }
  });

  it("'Cancelada em {data}.' fica num trecho sem quebra", () => {
    const html = card({ ...settled, achievedValue: null, status: "cancelled" });
    const sentence = SENTENCE.exec(html)?.[1] ?? "";
    const nowrap = NOWRAP_END.exec(sentence)?.[1] ?? "";
    expect(text(nowrap)).toMatch(CANCELLED_ON);
    expect(text(sentence)).toContain(
      "Valor da meta: R$ 1.500,00. Cancelada em "
    );
  });
});
