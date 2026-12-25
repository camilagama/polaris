// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasUnsentWork } from "../lib/unsent-work";
import { GoalsPanel } from "./goals-panel";
import type { GoalsState } from "./use-goals";

const h = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => ({
    busy: null,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: h.create,
    feedback: null,
    update: vi.fn(),
  }),
}));
vi.mock("./goal-card", () => ({
  ActiveGoalCard: () => null,
  SettledGoalCard: () => null,
}));
vi.mock("../subscription/limit-help", () => ({
  LimitHelp: () => null,
  LimitLeaveScope: ({ children }: { children: unknown }) => children,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

const TARGET_FIELD = { name: /^Valor da meta/ };
const NAME_FIELD = { name: /^Nome/ };
const KIND_FIELD = /O que medir/;
const PERIOD_BUTTON = /^Período da meta/;
const PERIOD_BUTTON_MONTH = /^Período da meta, 01\/12/;
const HELP = "Igual à sua última meta. Mude se quiser.";

function goal(changes: Partial<GoalReadModel> = {}): GoalReadModel {
  return {
    achievedValue: "4000.00",
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-11-30",
    id: "00000000-0000-4000-8000-000000000001",
    kind: "net_sales",
    name: "Meta de novembro",
    organizationId: "org_1",
    paused: false,
    progress: null,
    settledAt: "2026-12-01T03:00:00.000Z",
    startsOn: "2026-11-01",
    status: "missed",
    target: "5000.00",
    updatedAt: "2026-12-01T03:00:00.000Z",
    version: 1,
    ...changes,
  };
}

const read = (goals: GoalReadModel[]): GoalsState => ({
  error: null,
  goals,
  isLoading: false,
});
const READING: GoalsState = { error: null, goals: [], isLoading: true };

let actionsHost: HTMLElement;

function panel(state: GoalsState) {
  return (
    <GoalsPanel
      actionsHost={actionsHost}
      goals={{ reload: async () => true, state }}
      month="2026-12"
      organizationId="org_1"
      timezone="America/Sao_Paulo"
      today="2026-12-25"
    />
  );
}

function openNew(state: GoalsState) {
  const view = render(panel(state));
  fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));
  return view;
}

const target = () =>
  screen.getByRole<HTMLInputElement>("textbox", TARGET_FIELD);
const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", NAME_FIELD);
const kind = () => screen.getByRole("combobox", { name: KIND_FIELD });

function type(field: HTMLInputElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

async function pickKind(label: string) {
  const user = userEvent.setup();
  await user.click(kind());
  await user.click(await screen.findByRole("option", { name: label }));
}

async function clearPeriod() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: PERIOD_BUTTON }));
  await user.click(
    await screen.findByRole("button", { name: "Limpar" }, { timeout: 10_000 })
  );
}

async function closeWithEsc() {
  await userEvent.setup().keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Criar meta" }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  h.create.mockReset();
  h.create.mockResolvedValue("ok");
  window.history.replaceState(null, "", "/dashboard");
  actionsHost = document.createElement("div");
  document.body.append(actionsHost);
});

afterEach(() => {
  cleanup();
  actionsHost.remove();
});

describe("Nova meta vem com o tipo e o valor da última encerrada", () => {
  it("traz o tipo e o valor, com a ajuda ligada ao campo; o período é o mês atual e o nome fica vazio", () => {
    openNew(read([goal({ kind: "operating_result" })]));

    expect(target().value).toBe("5.000,00");
    expect(kind().textContent).toContain("Resultado estimado");
    expect(screen.getByText(HELP)).toBeTruthy();
    expect(target().getAttribute("aria-describedby")).toContain(
      "goal-create-target-hint"
    );
    expect(nameField().value).toBe("");
    expect(
      screen.getByRole("button", { name: PERIOD_BUTTON_MONTH })
    ).toBeTruthy();
  });

  it("o número de vendas vem sem casas", () => {
    openNew(read([goal({ kind: "sale_count", target: "120" })]));

    expect(target().value).toBe("120");
    expect(kind().textContent).toContain("Número de vendas");
  });

  it("nada é criado sem tocar em Criar meta; o toque envia o que veio preenchido", async () => {
    openNew(read([goal()]));
    expect(h.create).not.toHaveBeenCalled();

    await submit();

    expect(h.create).toHaveBeenCalledExactlyOnceWith({
      endsOn: "2026-12-31",
      kind: "net_sales",
      name: null,
      startsOn: "2026-12-01",
      target: "5000.00",
    });
  });

  it("dar um nome não mexe no que veio nem tira a ajuda", () => {
    openNew(read([goal()]));

    type(nameField(), "Dezembro");

    expect(target().value).toBe("5.000,00");
    expect(screen.getByText(HELP)).toBeTruthy();
  });

  it("mudar o valor tira a ajuda, e o valor apagado continua apagado", () => {
    openNew(read([goal()]));

    type(target(), "");

    expect(target().value).toBe("");
    expect(screen.queryByText(HELP)).toBeNull();
  });

  it("escolher de novo o mesmo tipo não muda nada", async () => {
    openNew(read([goal()]));

    await pickKind("Vendas líquidas");

    expect(screen.getByText(HELP)).toBeTruthy();
    expect(target().value).toBe("5.000,00");
  });

  it("trocar o tipo tira a ajuda, e o dinheiro não vale como número de vendas", async () => {
    openNew(read([goal()]));

    await pickKind("Número de vendas");

    expect(screen.queryByText(HELP)).toBeNull();
    expect(target().value).toBe("5.000,00");
    await submit();
    expect(
      screen.getByText("Use só números inteiros, por exemplo 50.")
    ).toBeTruthy();
    expect(h.create).not.toHaveBeenCalled();
  });

  it.each([
    ["sem meta encerrada", []],
    ["só com meta cancelada", [goal({ status: "cancelled" })]],
    [
      "com meta em andamento",
      [
        goal(),
        goal({
          id: "00000000-0000-4000-8000-000000000002",
          settledAt: null,
          status: "active",
        }),
      ],
    ],
  ])("%s o formulário é o de sempre", (_case, goals) => {
    openNew(read(goals));

    expect(target().value).toBe("");
    expect(kind().textContent).toContain("Vendas líquidas");
    expect(screen.queryByText(HELP)).toBeNull();
  });

  it("com a leitura das metas falha não traz nada, mesmo com a lista antiga na tela", () => {
    openNew({ error: "Não deu.", goals: [goal()], isLoading: false });

    expect(target().value).toBe("");
    expect(screen.queryByText(HELP)).toBeNull();
  });
});

describe("Nova meta aberta por ?meta=nova, antes de as metas serem lidas", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard?meta=nova");
  });

  it("vem preenchida quando a leitura termina", () => {
    const view = render(panel(READING));
    expect(target().value).toBe("");

    view.rerender(panel(read([goal({ kind: "sale_count", target: "40" })])));

    expect(target().value).toBe("40");
    expect(kind().textContent).toContain("Número de vendas");
    expect(screen.getByText(HELP)).toBeTruthy();
  });

  it.each([
    ["no nome", async () => type(nameField(), "Dezembro")],
    ["no valor", async () => type(target(), "7")],
    ["no tipo", () => pickKind("Resultado estimado")],
    ["no período", clearPeriod],
  ])(
    "quem já mexeu %s não tem nada preenchido",
    { timeout: 20_000 },
    async (_field, touch) => {
      const view = render(panel(READING));
      await touch();
      const before = [nameField().value, target().value];

      view.rerender(panel(read([goal({ kind: "sale_count", target: "40" })])));

      expect([nameField().value, target().value]).toEqual(before);
      expect(kind().textContent).not.toContain("Número de vendas");
      expect(screen.queryByText(HELP)).toBeNull();
    }
  );

  it("quem digitou e apagou já mexeu: nada é preenchido depois", () => {
    const view = render(panel(READING));
    type(nameField(), "D");
    type(nameField(), "");

    view.rerender(panel(read([goal()])));

    expect(target().value).toBe("");
  });
});

describe("Nova meta preenchida e o rascunho", () => {
  it("abrir e fechar com Esc sem mexer não guarda nada", async () => {
    const view = openNew(read([goal()]));
    expect(hasUnsentWork()).toBe(false);
    await closeWithEsc();
    expect(hasUnsentWork()).toBe(false);

    view.rerender(panel(read([goal({ target: "800.00" })])));
    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(target().value).toBe("800,00");
    expect(screen.getByText(HELP)).toBeTruthy();
  });

  it.each([
    ["escolher de novo o mesmo tipo", () => pickKind("Vendas líquidas")],
    [
      "digitar um nome e apagar",
      () => {
        type(nameField(), "D");
        type(nameField(), "");
      },
    ],
  ])("%s não guarda rascunho", async (_case, touch) => {
    const view = openNew(read([goal()]));
    await touch();
    expect(hasUnsentWork()).toBe(false);
    await closeWithEsc();

    view.rerender(panel(read([goal({ target: "800.00" })])));
    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(target().value).toBe("800,00");
  });

  it("o envio recusado por já haver meta em andamento guarda o que veio, para a abertura seguinte", async () => {
    h.create.mockResolvedValue("limit");
    const view = openNew(read([goal()]));
    await submit();
    view.rerender(
      panel(
        read([
          goal(),
          goal({
            id: "00000000-0000-4000-8000-000000000002",
            settledAt: null,
            status: "active",
          }),
        ])
      )
    );
    await closeWithEsc();

    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(target().value).toBe("5.000,00");
  });

  it("o rascunho guardado vale mais que o preenchimento", async () => {
    openNew(read([goal()]));
    type(target(), "6.500,00");
    await closeWithEsc();

    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(target().value).toBe("6.500,00");
    expect(screen.queryByText(HELP)).toBeNull();
  });

  it("o rascunho em que só o nome mudou volta com o valor que veio e a ajuda", async () => {
    openNew(read([goal()]));
    type(nameField(), "Dezembro");
    await closeWithEsc();

    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(nameField().value).toBe("Dezembro");
    expect(target().value).toBe("5.000,00");
    expect(screen.getByText(HELP)).toBeTruthy();
  });

  it("o rascunho feito antes da leitura não é preenchido na abertura seguinte", async () => {
    const view = openNew(READING);
    type(nameField(), "Dezembro");
    await closeWithEsc();

    view.rerender(panel(read([goal()])));
    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    expect(nameField().value).toBe("Dezembro");
    expect(target().value).toBe("");
  });

  it("depois de um envio recusado, a releitura com meta em andamento não apaga o formulário", async () => {
    h.create.mockResolvedValue("failed");
    const view = openNew(read([goal()]));
    await submit();

    view.rerender(
      panel(
        read([
          goal(),
          goal({
            id: "00000000-0000-4000-8000-000000000002",
            settledAt: null,
            status: "active",
          }),
        ])
      )
    );

    expect(target().value).toBe("5.000,00");
  });
});
