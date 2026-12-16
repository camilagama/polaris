// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { afterEach, describe, expect, it, vi } from "vitest";
import { goalErrorMessage } from "./goal-errors";
import { GoalHistoryBody, GoalHistoryToggle } from "./goal-history";
import { formatGoalDate, formatGoalValue } from "./goal-model";

// Tóquio difere do UTC e de São Paulo no dia de `first`, então nem o fuso do aparelho nem o UTC passam por ele.
const STORE_ZONE = "Asia/Tokyo";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

function goalOf(
  id: string,
  kind: "net_sales" | "sale_count" = "net_sales"
): GoalReadModel {
  return { id, kind, version: 1 } as unknown as GoalReadModel;
}

function bodyOf(id: string): HTMLElement {
  const body = document.getElementById(`goal-history-${id}`);
  if (!body) {
    throw new Error(`corpo do histórico da meta ${id} ausente`);
  }
  return body;
}

function renderBody(
  goal: GoalReadModel,
  open: boolean,
  timezone: string | null = STORE_ZONE
) {
  const ui = (isOpen: boolean) => (
    <GoalHistoryBody
      goal={goal}
      open={isOpen}
      organizationId="o1"
      timezone={timezone}
    />
  );
  const view = render(ui(open));
  return { ...view, setOpen: (isOpen: boolean) => view.rerender(ui(isOpen)) };
}

const change = (
  previousTarget: string,
  newTarget: string,
  changedAt = "2026-11-30T15:00:00.000Z"
) => ({ changedAt, newTarget, previousTarget });

afterEach(() => {
  cleanup();
  targetChanges.mockReset();
  vi.restoreAllMocks();
});

describe("o botão das mudanças da meta", () => {
  it("troca o rótulo e o aria-expanded ao abrir, liga o aria-controls ao corpo da própria meta e avisa uma vez ao clicar", () => {
    const onToggle = vi.fn();
    const goal = goalOf("g1");
    const view = render(
      <GoalHistoryToggle goal={goal} onToggle={onToggle} open={false} />
    );
    const closed = screen.getByRole("button", {
      name: "Mudanças da meta Vendas líquidas",
    });
    expect(closed.getAttribute("aria-expanded")).toBe("false");
    expect(closed.getAttribute("aria-controls")).toBe("goal-history-g1");

    fireEvent.click(closed);
    expect(onToggle).toHaveBeenCalledTimes(1);

    view.rerender(<GoalHistoryToggle goal={goal} onToggle={onToggle} open />);
    const open = screen.getByRole("button", {
      name: "Ocultar mudanças da meta Vendas líquidas",
    });
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(open.getAttribute("aria-controls")).toBe("goal-history-g1");
    expect(
      screen.queryByRole("button", { name: "Mudanças da meta Vendas líquidas" })
    ).toBe(null);

    cleanup();
    targetChanges.mockReturnValue(new Promise(() => undefined));
    renderBody(goal, false);
    expect(bodyOf("g1").id).toBe(open.getAttribute("aria-controls"));
  });

  it("dá a cada botão e a cada caixa o nome da sua meta, e só um de cada", () => {
    targetChanges.mockReturnValue(new Promise(() => undefined));
    const named = { ...goalOf("g1"), name: "Novembro" } as GoalReadModel;
    const other = { ...goalOf("g2"), name: "Dezembro" } as GoalReadModel;
    render(
      <div>
        {[named, other].map((goal) => (
          <div key={goal.id}>
            <GoalHistoryToggle goal={goal} onToggle={vi.fn()} open={false} />
            <GoalHistoryBody
              goal={goal}
              open
              organizationId="o1"
              timezone="UTC"
            />
          </div>
        ))}
      </div>
    );
    for (const [goal, title] of [
      [named, "Novembro"],
      [other, "Dezembro"],
    ] as const) {
      const button = screen.getByRole("button", {
        name: `Mudanças da meta ${title}`,
      });
      const box = screen.getByRole("group", {
        name: `Mudanças da meta ${title}`,
      });
      expect(button.getAttribute("aria-controls")).toBe(bodyOf(goal.id).id);
      expect(bodyOf(goal.id).contains(box)).toBe(true);
    }
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.getAllByRole("group")).toHaveLength(2);
  });

  it("numa meta sem nome, o nome do botão aberto e fechado e o da caixa usam o tipo da meta, e o texto visível não muda", () => {
    targetChanges.mockReturnValue(new Promise(() => undefined));
    const goal = goalOf("g1", "sale_count");
    const view = render(
      <>
        <GoalHistoryToggle goal={goal} onToggle={vi.fn()} open={false} />
        <GoalHistoryBody goal={goal} open organizationId="o1" timezone="UTC" />
      </>
    );
    const closed = screen.getByRole("button", {
      name: "Mudanças da meta Número de vendas",
    });
    expect(closed.textContent).toBe("Mudanças da meta");
    expect(
      screen.getByRole("group", { name: "Mudanças da meta Número de vendas" })
    ).toBeTruthy();

    view.rerender(<GoalHistoryToggle goal={goal} onToggle={vi.fn()} open />);
    const open = screen.getByRole("button", {
      name: "Ocultar mudanças da meta Número de vendas",
    });
    expect(open.textContent).toBe("Ocultar mudanças da meta");
  });

  it("dá um id diferente ao corpo de cada meta", () => {
    render(
      <>
        <GoalHistoryBody
          goal={goalOf("g1")}
          open={false}
          organizationId="o1"
          timezone="UTC"
        />
        <GoalHistoryBody
          goal={goalOf("g2")}
          open={false}
          organizationId="o1"
          timezone="UTC"
        />
      </>
    );
    expect(bodyOf("g1")).not.toBe(bodyOf("g2"));
  });
});

describe("a lista das mudanças da meta", () => {
  it("escreve uma linha por mudança, na ordem do servidor, com o valor de antes, o de depois e a data no fuso da loja", async () => {
    const first = change("5000.00", "6000.00", "2026-11-30T20:00:00.000Z");
    const second = change("4000.00", "5000.00", "2026-11-12T15:00:00.000Z");
    targetChanges.mockResolvedValue({ changes: [first, second] });
    renderBody(goalOf("g1"), true);

    const items = await screen.findAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(
      [first, second].map(
        (item) =>
          `de ${formatGoalValue("net_sales", item.previousTarget)} para ${formatGoalValue("net_sales", item.newTarget)} em ${formatGoalDate(item.changedAt, STORE_ZONE)}`
      )
    );
    for (const other of ["UTC", "America/Sao_Paulo"]) {
      expect(formatGoalDate(first.changedAt, STORE_ZONE)).not.toBe(
        formatGoalDate(first.changedAt, other)
      );
    }
    expect(screen.queryByText("O valor da meta nunca mudou.")).toBe(null);
  });

  it("uma mudança só não vira 'nunca mudou'", async () => {
    targetChanges.mockResolvedValue({
      changes: [change("5000.00", "6000.00")],
    });
    renderBody(goalOf("g1"), true);
    expect(await screen.findAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("O valor da meta nunca mudou.")).toBe(null);
  });

  it("duas mudanças no mesmo instante com alvos diferentes são duas linhas, sem chave repetida", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const at = "2026-11-30T15:00:00.000Z";
    targetChanges.mockResolvedValue({
      changes: [
        change("5000.00", "6000.00", at),
        change("6000.00", "7000.00", at),
      ],
    });
    renderBody(goalOf("g1"), true);
    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
  });

  it("meta de contagem escreve o número, sem R$", async () => {
    targetChanges.mockResolvedValue({ changes: [change("10", "12")] });
    renderBody(goalOf("g1", "sale_count"), true);
    const item = await screen.findByRole("listitem");
    expect(item.textContent).toContain("de 10 para 12");
    expect(item.textContent).not.toContain("R$");
  });
});

describe("a falha da leitura das mudanças da meta", () => {
  it("mostra o erro do histórico com 'Tentar novamente', relê ao clicar e troca o erro pela lista, com aria-busy durante a espera", async () => {
    const cause = new Error("rede caiu");
    targetChanges.mockRejectedValueOnce(cause);
    let answer: (value: unknown) => void = () => undefined;
    targetChanges.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    renderBody(goalOf("g1"), true);
    const list = () => bodyOf("g1").firstElementChild;

    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      withoutRetryAsk(goalErrorMessage(cause, "history"))
    );
    expect(list()?.getAttribute("aria-busy")).toBe("false");

    fireEvent.click(retry);
    await waitFor(() => expect(list()?.getAttribute("aria-busy")).toBe("true"));
    expect(targetChanges).toHaveBeenCalledTimes(2);

    answer({ changes: [change("5000.00", "6000.00")] });
    expect(await screen.findAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBe(null);
    expect(list()?.getAttribute("aria-busy")).toBe("false");
  });

  it("na primeira leitura o corpo já está ocupado", () => {
    targetChanges.mockReturnValue(new Promise(() => undefined));
    renderBody(goalOf("g1"), true);
    expect(bodyOf("g1").firstElementChild?.getAttribute("aria-busy")).toBe(
      "true"
    );
    expect(within(bodyOf("g1")).getByRole("status")).toBeTruthy();
  });
});

describe("a leitura só com o histórico aberto", () => {
  it("fechado, o corpo existe escondido, vazio, e nada é lido; ao abrir lê uma vez com a meta e a loja", async () => {
    targetChanges.mockResolvedValue({ changes: [] });
    const { setOpen } = renderBody(goalOf("g1"), false);
    const body = bodyOf("g1");
    expect(body.hasAttribute("hidden")).toBe(true);
    expect(body.childElementCount).toBe(0);
    expect(targetChanges).not.toHaveBeenCalled();

    setOpen(true);
    await screen.findByText("O valor da meta nunca mudou.");
    expect(bodyOf("g1").hasAttribute("hidden")).toBe(false);
    expect(targetChanges).toHaveBeenCalledTimes(1);
    expect(targetChanges.mock.calls[0]?.[0]).toEqual({
      id: "g1",
      organizationId: "o1",
    });
  });
});
