// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode, RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOAL_LIMIT_REACHED } from "./goal-errors";
import type { GoalCreateInput, GoalDraft, GoalEditInput } from "./goal-model";
import { GoalsPanel } from "./goals-panel";
import type { GoalOutcome } from "./use-goal-commands";
import type { GoalsState } from "./use-goals";

interface FakeFeedback {
  kind: "error" | "success";
  text: string;
}

interface FakeCommands {
  busy: string | null;
  cancel: ReturnType<typeof vi.fn>;
  clearFeedback: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
  feedback: FakeFeedback | null;
  update: ReturnType<typeof vi.fn>;
}

interface FakeFormProps {
  finalFocus: () => HTMLElement | boolean;
  feedback: FakeFeedback | null;
  feedbackRef: RefObject<HTMLDivElement | null>;
  keptDraft: GoalDraft | undefined;
  onCancel: () => void;
  onDismiss: () => void;
  onDraftChange: (draft: GoalDraft | null) => void;
  onSave: (input: GoalCreateInput) => Promise<boolean>;
  open: boolean;
  saving: boolean;
}

interface FakeCardProps {
  goal: GoalReadModel;
  onCancel: (goal: GoalReadModel) => Promise<GoalOutcome>;
  onDismissFailure: () => void;
  onSave: (goal: GoalReadModel, input: GoalEditInput) => Promise<GoalOutcome>;
  pausedHelp: unknown;
}

const LIMIT_HELP = { marca: "limite" };
const PAUSED_HELP = { marca: "pausada" };

const h = vi.hoisted(() => ({
  cardProps: null as FakeCardProps | null,
  commands: {} as FakeCommands,
  formProps: null as FakeFormProps | null,
  keepForReturn: vi.fn(),
  limitCalls: { count: 0 },
  saved: [] as boolean[],
  showLimit: vi.fn(),
  showPaused: vi.fn(),
  takeKept: vi.fn(),
}));

function typeDraft() {
  h.formProps?.onDraftChange({
    endsOn: "2026-12-31",
    kind: "net_sales",
    name: "x",
    startsOn: "2026-12-01",
    target: "5000,00",
  });
}

function submitForm() {
  h.formProps
    ?.onSave({ kind: "net_sales" } as unknown as GoalCreateInput)
    .then((saved) => h.saved.push(saved))
    .catch(() => undefined);
}

vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => h.commands,
}));
vi.mock("./goal-form", () => ({
  GoalCreateForm: (props: FakeFormProps) => {
    h.formProps = props;
    return (
      <div
        data-feedback={props.feedback?.text ?? ""}
        data-kept={
          props.keptDraft === undefined
            ? undefined
            : JSON.stringify(props.keptDraft)
        }
        data-open={String(props.open)}
        data-saving={String(props.saving)}
        data-testid="form"
      >
        <div
          data-testid="feedback-target"
          ref={props.feedbackRef}
          tabIndex={-1}
        >
          aviso
        </div>
        <button onClick={typeDraft} type="button">
          digitar
        </button>
        <button onClick={props.onCancel} type="button">
          cancelar
        </button>
        <button onClick={props.onDismiss} type="button">
          esc
        </button>
        <button onClick={submitForm} type="button">
          salvar
        </button>
      </div>
    );
  },
}));
vi.mock("./goal-card", () => ({
  ActiveGoalCard: (props: FakeCardProps) => {
    h.cardProps = props;
    return (
      <span
        data-paused-help={JSON.stringify(props.pausedHelp)}
        data-testid="active-card"
      >
        {props.goal.id}
      </span>
    );
  },
  SettledGoalCard: ({ goal }: { goal: GoalReadModel }) => (
    <span data-testid="settled-card">{goal.id}</span>
  ),
}));
vi.mock("../subscription/limit-help", () => ({
  LimitHelp: (): ReactNode => null,
  useLimitHelp: () => {
    const isFirst = h.limitCalls.count % 2 === 0;
    h.limitCalls.count += 1;
    return {
      help: isFirst ? LIMIT_HELP : PAUSED_HELP,
      show: isFirst ? h.showLimit : h.showPaused,
    };
  },
}));
vi.mock("../lib/kept-for-return", () => ({
  keepForReturn: h.keepForReturn,
  takeKept: h.takeKept,
}));

const REFRESH_NAME = /Atualizar metas/;

const draft: GoalDraft = {
  endsOn: "2026-12-31",
  kind: "net_sales",
  name: "x",
  startsOn: "2026-12-01",
  target: "5000,00",
};

function makeGoal(
  id: string,
  over: Partial<GoalReadModel> = {}
): GoalReadModel {
  return {
    endsOn: "2026-12-31",
    id,
    paused: false,
    startsOn: "2026-12-01",
    status: "active",
    ...over,
  } as unknown as GoalReadModel;
}

const loaded = (goals: GoalReadModel[] = []): GoalsState => ({
  error: null,
  goals,
  isLoading: false,
});

const reload = vi.fn(() => Promise.resolve(true));
let host: HTMLDivElement;

function panel(state: GoalsState, actionsHost: HTMLElement | null = host) {
  return (
    <GoalsPanel
      actionsHost={actionsHost}
      goals={{ reload, state }}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-01"
    />
  );
}

function mount(
  state: GoalsState = loaded(),
  actionsHost: HTMLElement | null = host
) {
  return render(panel(state, actionsHost));
}

const form = () => screen.getByTestId("form");
const region = () => screen.getByRole("region", { name: "Metas" });
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.useFakeTimers();
  h.commands = {
    busy: null,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: vi.fn(),
    feedback: null,
    update: vi.fn(),
  };
  h.limitCalls.count = 0;
  h.formProps = null;
  h.cardProps = null;
  h.saved = [];
  h.showLimit.mockReset();
  h.showPaused.mockReset();
  h.keepForReturn.mockReset();
  h.takeKept.mockReset();
  h.takeKept.mockReturnValue(undefined);
  reload.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState({}, "", "/dashboard?aba=metas");
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(() => {
  cleanup();
  host.remove();
  vi.useRealTimers();
});

describe("GoalsPanel: o endereço que o Início usa", () => {
  it("o link do Início abre o formulário e sai do endereço, e o resto da consulta fica", () => {
    window.history.replaceState(
      {},
      "",
      "/dashboard?aba=metas&meta=nova&busca=x"
    );
    const { length } = window.history;
    mount();
    expect(form().getAttribute("data-open")).toBe("true");
    expect(window.location.search).toBe("?aba=metas&busca=x");
    expect(window.history.length).toBe(length);
  });

  it("o link da lista leva ao painel, dá o foco à região Metas e sai do endereço", () => {
    window.history.replaceState(
      {},
      "",
      "/dashboard?aba=metas&meta=lista&busca=x"
    );
    mount();
    expect(form().getAttribute("data-open")).toBe("false");
    expect(window.location.search).toBe("?aba=metas&busca=x");
    act(() => {
      vi.runAllTimers();
    });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(region());
  });

  it("sem o parâmetro meta o formulário fica fechado e o endereço não muda", () => {
    const before = window.location.href;
    mount();
    expect(form().getAttribute("data-open")).toBe("false");
    expect(window.location.href).toBe(before);
    act(() => {
      vi.runAllTimers();
    });
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("GoalsPanel: os botões da linha do título", () => {
  it("Nova meta e Atualizar metas entram no espaço da linha do título", () => {
    mount();
    expect(
      within(host).getByRole("button", { name: "Nova meta" })
    ).toBeTruthy();
    expect(
      within(host).getByRole("button", { name: REFRESH_NAME })
    ).toBeTruthy();
  });

  it("Atualizar metas lê as metas de novo", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: REFRESH_NAME }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("sem o espaço da linha do título não há botão", () => {
    mount(loaded(), null);
    expect(screen.queryByRole("button", { name: "Nova meta" })).toBeNull();
    expect(screen.queryByRole("button", { name: REFRESH_NAME })).toBeNull();
  });

  it("os dois botões ficam desligados enquanto um comando roda", () => {
    h.commands.busy = "create";
    mount();
    const newButton = screen.getByRole("button", { name: "Nova meta" });
    const refresh = screen.getByRole("button", { name: REFRESH_NAME });
    expect((newButton as HTMLButtonElement).disabled).toBe(true);
    expect((refresh as HTMLButtonElement).disabled).toBe(true);
    expect(form().getAttribute("data-saving")).toBe("true");
  });

  it("Nova meta limpa o feedback uma vez e abre o formulário", () => {
    mount();
    press("Nova meta");
    expect(h.commands.clearFeedback).toHaveBeenCalledTimes(1);
    expect(form().getAttribute("data-open")).toBe("true");
  });
});

describe("GoalsPanel: o rascunho do formulário", () => {
  it("Esc fecha e guarda o rascunho para a próxima abertura", () => {
    mount();
    press("Nova meta");
    press("digitar");
    press("esc");
    expect(form().getAttribute("data-open")).toBe("false");
    press("Nova meta");
    expect(form().getAttribute("data-open")).toBe("true");
    expect(form().getAttribute("data-kept")).toBe(JSON.stringify(draft));
  });

  it("Cancelar fecha e joga o rascunho fora", () => {
    mount();
    press("Nova meta");
    press("digitar");
    press("cancelar");
    expect(form().getAttribute("data-open")).toBe("false");
    press("Nova meta");
    expect(form().getAttribute("data-open")).toBe("true");
    expect(form().getAttribute("data-kept")).toBeNull();
  });

  it("o rascunho guardado na ida ao Pro volta na primeira abertura", () => {
    h.takeKept.mockImplementation((key: string) =>
      key === "goals:org-1" ? draft : undefined
    );
    mount();
    expect(h.takeKept).toHaveBeenCalledWith("goals:org-1");
    press("Nova meta");
    expect(form().getAttribute("data-open")).toBe("true");
    expect(form().getAttribute("data-kept")).toBe(JSON.stringify(draft));
  });

  it("ao desmontar com um rascunho guardado, o painel o entrega para a volta", () => {
    h.takeKept.mockReturnValue(draft);
    const view = mount();
    expect(h.keepForReturn).not.toHaveBeenCalled();
    view.unmount();
    expect(h.keepForReturn).toHaveBeenCalledWith("goals:org-1", draft);
  });

  it("ao desmontar depois de Cancelar, nada fica guardado", () => {
    h.takeKept.mockReturnValue(draft);
    const view = mount();
    press("cancelar");
    view.unmount();
    expect(h.keepForReturn).toHaveBeenCalledWith("goals:org-1", null);
  });
});

describe("GoalsPanel: o resultado do salvamento", () => {
  async function save(outcome: GoalOutcome) {
    h.commands.create.mockResolvedValue(outcome);
    mount();
    press("Nova meta");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "salvar" }));
      await Promise.resolve();
    });
  }

  it("meta criada fecha o formulário e o salvamento devolve true", async () => {
    await save("ok");
    expect(form().getAttribute("data-open")).toBe("false");
    expect(h.saved).toEqual([true]);
  });

  it("a falha mantém o formulário como digitado e devolve false", async () => {
    await save("failed");
    expect(form().getAttribute("data-open")).toBe("true");
    expect(h.saved).toEqual([false]);
    expect(h.showLimit).not.toHaveBeenCalled();
  });

  it("o limite do plano mantém o formulário, pede a ajuda do plano e leva o foco ao aviso", async () => {
    await save("limit");
    expect(form().getAttribute("data-open")).toBe("true");
    expect(h.saved).toEqual([false]);
    expect(h.showLimit).toHaveBeenCalledTimes(1);
    expect(h.showLimit).toHaveBeenCalledWith("goals");
    act(() => {
      vi.runAllTimers();
    });
    expect(document.activeElement).toBe(screen.getByTestId("feedback-target"));
  });

  it("o conflito fecha o formulário como a meta criada e devolve false", async () => {
    await save("conflict");
    expect(form().getAttribute("data-open")).toBe("false");
    expect(h.saved).toEqual([false]);
  });
});

describe("GoalsPanel: o feedback dos comandos", () => {
  const success: FakeFeedback = { kind: "success", text: "Meta criada." };
  const failure: FakeFeedback = {
    kind: "error",
    text: "Não foi possível salvar a meta.",
  };

  it("com o formulário fechado o feedback aparece sob a nota", () => {
    h.commands.feedback = success;
    mount();
    expect(screen.getByText("Meta criada.")).toBeTruthy();
  });

  it("com o formulário aberto o painel não repete o feedback de sucesso", () => {
    h.commands.feedback = success;
    window.history.replaceState({}, "", "/dashboard?aba=metas&meta=nova");
    mount();
    expect(form().getAttribute("data-open")).toBe("true");
    expect(screen.queryByText("Meta criada.")).toBeNull();
    expect(form().getAttribute("data-feedback")).toBe("");
  });

  it("com o formulário aberto o erro vai só para dentro dele", () => {
    h.commands.feedback = failure;
    window.history.replaceState({}, "", "/dashboard?aba=metas&meta=nova");
    mount();
    expect(screen.queryByText(failure.text)).toBeNull();
    expect(form().getAttribute("data-feedback")).toBe(failure.text);
  });

  it("com o formulário fechado o aviso do limite do plano aparece sob a nota", () => {
    h.commands.feedback = { kind: "error", text: GOAL_LIMIT_REACHED };
    mount();
    expect(screen.getByText(GOAL_LIMIT_REACHED)).toBeTruthy();
  });
});

describe("GoalsPanel: a meta pausada pelo plano", () => {
  it("pede a ajuda do Pro uma vez, e não de novo a cada desenho", () => {
    const state = loaded([makeGoal("g1", { paused: true })]);
    const view = mount(state);
    expect(h.showPaused).toHaveBeenCalledTimes(1);
    expect(h.showPaused).toHaveBeenCalledWith("goals");
    view.rerender(panel(state));
    view.rerender(panel(loaded([makeGoal("g1", { paused: true })])));
    expect(h.showPaused).toHaveBeenCalledTimes(1);
    expect(h.showLimit).not.toHaveBeenCalled();
  });

  it("sem meta pausada não pede a ajuda", () => {
    mount(loaded([makeGoal("g1")]));
    expect(h.showPaused).not.toHaveBeenCalled();
    expect(h.showLimit).not.toHaveBeenCalled();
  });
});

describe("GoalsPanel: o que o painel entrega ao formulário e aos cartões", () => {
  const input = { name: "Novo nome", target: "6000.00" } as GoalEditInput;

  it("o foco da dispensa volta ao botão Nova meta, e à região quando a linha do título não é desenhada", () => {
    const view = mount();
    expect(h.formProps?.finalFocus()).toBe(
      screen.getByRole("button", { name: "Nova meta" })
    );
    view.unmount();

    mount(loaded(), null);
    expect(h.formProps?.finalFocus()).toBe(region());
  });

  it("o cartão da meta ativa salva pelo comando de atualizar e devolve o que ele devolve", async () => {
    const goal = makeGoal("g1");
    h.commands.update.mockResolvedValue("ok");
    mount(loaded([goal]));
    const outcome = await h.cardProps?.onSave(goal, input);
    expect(h.commands.update).toHaveBeenCalledTimes(1);
    expect(h.commands.update).toHaveBeenCalledWith(goal, input);
    expect(outcome).toBe("ok");
    expect(h.commands.cancel).not.toHaveBeenCalled();
  });

  it("uma edição que falha diz o erro só dentro do diálogo, e ao fechá-lo o aviso sai", async () => {
    const goal = makeGoal("g1");
    const failure: FakeFeedback = {
      kind: "error",
      text: "Não foi possível salvar a meta.",
    };
    h.commands.feedback = failure;
    h.commands.update.mockResolvedValue("failed");
    mount(loaded([goal]));
    expect(screen.getByText(failure.text)).toBeTruthy();

    await act(async () => {
      await h.cardProps?.onSave(goal, input);
    });
    expect(screen.queryByText(failure.text)).toBeNull();

    act(() => h.cardProps?.onDismissFailure());
    expect(h.commands.clearFeedback).toHaveBeenCalledTimes(1);
  });

  it.each<GoalReadModel["status"]>(["cancelled", "completed"])(
    "depois da falha, se o cartão sai da lista na releitura (%s), o aviso de cima volta",
    async (leftAs) => {
      const goal = makeGoal("g1");
      const failure: FakeFeedback = {
        kind: "error",
        text: "Não foi possível salvar a meta.",
      };
      h.commands.feedback = failure;
      h.commands.update.mockResolvedValue("failed");
      const view = mount(loaded([goal]));
      await act(async () => {
        await h.cardProps?.onSave(goal, input);
      });
      expect(screen.queryByText(failure.text)).toBeNull();

      view.rerender(panel(loaded([{ ...goal, version: 2 }])));
      expect(screen.queryByText(failure.text)).toBeNull();

      view.rerender(panel(loaded([{ ...goal, status: leftAs }])));
      expect(screen.getByText(failure.text)).toBeTruthy();

      view.rerender(panel(loaded([])));
      expect(screen.getByText(failure.text)).toBeTruthy();
    }
  );

  it.each<GoalOutcome>(["ok", "failed"])(
    "cancelar a meta (%s) devolve a resposta do comando e leva o foco à região",
    async (answer) => {
      const goal = makeGoal("g1");
      h.commands.cancel.mockResolvedValue(answer);
      mount(loaded([goal]));
      const card = screen.getByTestId("active-card");
      card.tabIndex = 0;
      card.focus();
      expect(document.activeElement).toBe(card);

      let outcome: GoalOutcome | undefined;
      await act(async () => {
        outcome = await h.cardProps?.onCancel(goal);
      });
      expect(h.commands.cancel).toHaveBeenCalledWith(goal);
      expect(outcome).toBe(answer);
      expect(document.activeElement).toBe(card);
      act(() => {
        vi.runAllTimers();
      });
      expect(document.activeElement).toBe(region());
    }
  );

  it("o cartão recebe a ajuda da meta pausada e não a do limite do plano", () => {
    mount(loaded([makeGoal("g1")]));
    expect(screen.getByTestId("active-card").dataset.pausedHelp).toBe(
      JSON.stringify(PAUSED_HELP)
    );
  });
});

describe("GoalsPanel: a lista", () => {
  it("lendo sem metas diz que carrega", () => {
    mount({ error: null, goals: [], isLoading: true });
    expect(screen.getByText("Carregando as metas…")).toBeTruthy();
    expect(screen.queryByText("Nenhuma meta ainda.")).toBeNull();
  });

  it("depois da leitura sem metas diz que não há nenhuma", () => {
    mount(loaded());
    expect(screen.getByText("Nenhuma meta ainda.")).toBeTruthy();
    expect(screen.queryByText("Carregando as metas…")).toBeNull();
  });

  it("o erro de leitura tem o botão que lê de novo", () => {
    mount({
      error: "Não foi possível ler as metas.",
      goals: [],
      isLoading: false,
    });
    expect(screen.queryByText("Nenhuma meta ainda.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("com meta ativa e meta concluída mostra os dois grupos, um cartão em cada", () => {
    mount(
      loaded([
        makeGoal("g-ativa"),
        makeGoal("g-feita", {
          settledAt: "2026-11-30T12:00:00.000Z",
          status: "completed",
        } as Partial<GoalReadModel>),
      ])
    );
    expect(screen.getByRole("heading", { name: "Em andamento" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Encerradas" })).toBeTruthy();
    expect(screen.getAllByTestId("active-card")).toHaveLength(1);
    expect(screen.getAllByTestId("settled-card")).toHaveLength(1);
  });

  it("só com metas ativas não há o grupo Encerradas", () => {
    mount(loaded([makeGoal("g1"), makeGoal("g2")]));
    expect(screen.getByRole("heading", { name: "Em andamento" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Encerradas" })).toBeNull();
    expect(screen.getAllByTestId("active-card")).toHaveLength(2);
  });
});
