import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type ClosedStore,
  PANEL_BACK_HOME,
  phaseLines,
  UNDO_OPEN_LINE,
} from "./closed-store-model";
import { StatusCard } from "./closed-store-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const NOW = Date.parse("2026-10-30T12:00:00.000Z");
const STORE: ClosedStore = {
  canRecover: true,
  deletableFrom: "2027-01-18T03:00:00.000Z",
  deletionDate: "2027-01-18",
  exportOpenUntil: "2027-01-18T03:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja de Teste",
  phase: "closing",
  recoverUntil: "2026-11-19T12:00:00.000Z",
  renewal: "not_handled",
  requestedAt: "2026-10-20T12:00:00.000Z",
  timezone: "America/Sao_Paulo",
};
const noop = () => undefined;
const DIGIT = /\d/;
const COPY_LINK = /<a[^>]*href="#copia-dos-dados"[^>]*>Ver cópia dos dados</;
const DAYS_LEFT = /whitespace-nowrap[^"]*">\s*· faltam 20 dias/;

const card = (store: ClosedStore) =>
  renderToStaticMarkup(
    <StatusCard
      now={NOW}
      online
      onRefresh={noop}
      onUndo={noop}
      reading={false}
      store={store}
    />
  );

describe("o cartão Situação da loja encerrada (ENT-39 a ENT-44)", () => {
  it("tem moldura e título, como os cartões de baixo", () => {
    const html = card(STORE);
    expect(html).toContain('data-slot="card-frame"');
    expect(html).toContain(">Situação</h2>");
  });

  it("não tem botão de tinta: ver a cópia é um link e o botão de atualizar diz o que atualiza", () => {
    const html = card(STORE);
    expect(html).not.toContain("Baixar meus dados");
    expect(html).not.toContain("bg-primary");
    expect(html).toMatch(COPY_LINK);
    expect(html).toContain("Atualizar situação");
  });

  it("o parágrafo não repete as datas, que ficam na lista", () => {
    expect(phaseLines(STORE, NOW)).toEqual([UNDO_OPEN_LINE]);
    expect(UNDO_OPEN_LINE).not.toMatch(DIGIT);
    expect(card(STORE)).toContain("Dados apagados a partir de");
  });

  it("os dias que faltam descem junto, e a coluna dos rótulos tem largura fixa", () => {
    const html = card(STORE);
    expect(html).toContain("sm:grid-cols-[13rem_1fr]");
    expect(html).toMatch(DAYS_LEFT);
  });

  it("o destino da tela diz o mesmo nome do shell", () => {
    expect(PANEL_BACK_HOME).toBe("Ir para o Início");
  });
});
