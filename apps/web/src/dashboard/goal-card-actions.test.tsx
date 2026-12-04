// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonVariants } from "@/ui/button";
import { ActiveGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const goal: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Novembro",
  organizationId: "org",
  paused: false,
  progress: {
    percent: "30.0",
    periodEnded: false,
    reached: false,
    value: "1500.00",
  },
  settledAt: null,
  startsOn: "2026-11-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-11-01T12:00:00.000Z",
  version: 1,
};

const CANCEL_NAME = /Cancelar meta/;
const CANCEL_TITLE = /Cancelar a meta/;
const EDIT_NAME = /Editar meta/;
const GHOST_TOKENS = buttonVariants({ size: "sm", variant: "ghost" }).split(
  " "
);
const OUTLINE_ONLY = buttonVariants({ size: "sm", variant: "outline" })
  .split(" ")
  .filter((token) => !GHOST_TOKENS.includes(token));
const done = () => Promise.resolve("ok" as const);

function renderCard(
  overrides: Partial<GoalReadModel> = {},
  onCancel: () => Promise<"ok"> = done
) {
  return render(
    <ActiveGoalCard
      busyKey={null}
      goal={{ ...goal, ...overrides }}
      onCancel={onCancel}
      onSave={done}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-11-19"
    />
  );
}

describe("as ações do cartão de uma meta em andamento", () => {
  afterEach(cleanup);

  it("deixa Editar e Histórico do alvo como botões de contorno e Cancelar meta fora deles", () => {
    renderCard();
    for (const name of ["Editar meta Novembro", "Histórico do alvo"]) {
      const classes = screen.getByRole("button", { name }).className.split(" ");
      expect(OUTLINE_ONLY.length).toBeGreaterThan(0);
      expect(OUTLINE_ONLY.filter((token) => !classes.includes(token))).toEqual(
        []
      );
    }
    expect(screen.queryByRole("button", { name: CANCEL_NAME })).toBeNull();
  });

  it("guarda Cancelar meta, destrutivo, no menu do canto, e ele pede a confirmação", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Novembro" })
    );
    const item = await screen.findByRole("menuitem", {
      name: "Cancelar meta Novembro",
    });
    expect(item.getAttribute("data-variant")).toBe("destructive");
    await user.click(item);
    expect(
      await screen.findByRole("heading", { name: CANCEL_TITLE })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manter meta" })).toBeTruthy();
  });

  it("Manter meta devolve o foco ao menu do canto", async () => {
    const user = userEvent.setup();
    renderCard();
    const menu = screen.getByRole("button", {
      name: "Mais ações para Novembro",
    });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Manter meta" })
    );
    await waitFor(() => expect(document.activeElement).toBe(menu));
  });

  it("numa meta pausada pelo plano não há Editar, e Cancelar meta continua no menu", async () => {
    const user = userEvent.setup();
    renderCard({ paused: true });
    expect(screen.queryByRole("button", { name: EDIT_NAME })).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Novembro" })
    );
    expect(
      await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
    ).toBeTruthy();
  });

  it("Editar abre o diálogo de formulário da meta, e o formulário traz Cancelar edição", async () => {
    const user = userEvent.setup();
    renderCard();
    await user.click(
      screen.getByRole("button", { name: "Editar meta Novembro" })
    );
    expect(
      await screen.findByRole("heading", { name: "Editar a meta Novembro" })
    ).toBeTruthy();
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancelar edição",
      })
    ).toBeTruthy();
  });

  it("depois de confirmar o cancelamento o foco não volta ao menu do canto e fica no body, porque quem o recebe é a região, no painel", async () => {
    const user = userEvent.setup();
    renderCard({}, done);
    const menu = screen.getByRole("button", {
      name: "Mais ações para Novembro",
    });
    await user.click(menu);
    await user.click(
      await screen.findByRole("menuitem", { name: "Cancelar meta Novembro" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Confirmar cancelamento" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).not.toBe(menu);
    // o cartão sozinho devolve o foco a ninguém: a região Metas o recebe no painel (goals-panel.test.tsx)
    expect(document.activeElement).toBe(document.body);
  });

  it("fechar a edição devolve o foco ao botão Editar", async () => {
    const user = userEvent.setup();
    renderCard();
    const edit = screen.getByRole("button", { name: "Editar meta Novembro" });
    await user.click(edit);
    await user.click(
      await screen.findByRole("button", { name: "Cancelar edição" })
    );
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });
});
