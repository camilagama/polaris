// @vitest-environment happy-dom
import type { ExpenseRuleReadModel } from "@polaris/contracts";
import {
  cleanup,
  getDefaultNormalizer,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { browserConnection } from "../lib/browser-connection";
import { formatCalendarDate } from "../lib/format";
import { expenseErrorMessage } from "./expense-errors";
import { expenseGroupLabel } from "./expense-model";
import type { ExpenseRuleForm } from "./expense-rule-form";
import { ruleFrequencyLabel } from "./expense-rule-model";

const listRules = vi.fn();
const createRule = vi.fn();
const updateRule = vi.fn();
const archiveRule = vi.fn();
const restoreRule = vi.fn();
const connection = { online: true };
const calls: string[] = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      archiveRule: (input: unknown) => archiveRule(input),
      createRule: (input: unknown) => createRule(input),
      listRules: (input: unknown, options: unknown) =>
        listRules(input, options),
      restoreRule: (input: unknown) => restoreRule(input),
      updateRule: (input: unknown) => updateRule(input),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const SAVED_ENTRY = {
  amount: "10,00",
  categoryId: "c1",
  description: "Aluguel",
  endsOn: null,
  frequency: "monthly" as const,
  payee: null,
  startsOn: "2026-12-01",
};

const saves = new WeakMap<object, () => void>();

function save(onSave: (input: typeof SAVED_ENTRY) => unknown): () => void {
  let handler = saves.get(onSave);
  if (!handler) {
    handler = () => {
      onSave(SAVED_ENTRY);
    };
    saves.set(onSave, handler);
  }
  return handler;
}

vi.mock("./expense-rule-form", () => ({
  ExpenseRuleForm: ({
    editing,
    feedback,
    onCancel,
    onSave,
  }: ComponentProps<typeof ExpenseRuleForm>) => (
    <div data-testid="rule-form">
      <p>{editing?.description ?? "nova"}</p>
      <p>{feedback?.text}</p>
      <button onClick={save(onSave)} type="button">
        salvar
      </button>
      <button onClick={onCancel} type="button">
        cancelar
      </button>
    </div>
  ),
}));

import { ExpenseRulesPanel, emptyRulesText } from "./expense-rules-panel";

const NEXT_TEXT = /Próxima:/;
const WHITESPACE = /\s+/g;
const organizationId = "org_1";
const onChanged = vi.fn();

function ruleOf(id: string, rest: Partial<ExpenseRuleReadModel> = {}) {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryName: "Aluguel e contas",
    description: id,
    endsOn: null,
    frequency: "monthly",
    id,
    nextOccurrenceOn: "2026-12-05",
    payee: null,
    startsOn: "2026-01-05",
    status: "active",
    version: 1,
    ...rest,
  } as unknown as ExpenseRuleReadModel;
}

const aluguel = (rest: Partial<ExpenseRuleReadModel> = {}) =>
  ruleOf("rule-a", { description: "Aluguel", version: 3, ...rest });
const internet = (rest: Partial<ExpenseRuleReadModel> = {}) =>
  ruleOf("rule-b", { description: "Internet", ...rest });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function serverHolds(rules: ExpenseRuleReadModel[]) {
  listRules.mockImplementation(() => {
    calls.push("reload");
    return Promise.resolve({ rules });
  });
}

function renderPanel() {
  return render(
    <ExpenseRulesPanel
      categories={[]}
      enabled
      onChanged={onChanged}
      organizationId={organizationId}
      today="2026-12-01"
    />
  );
}

async function renderLoaded(rules: ExpenseRuleReadModel[]) {
  serverHolds(rules);
  const view = renderPanel();
  await waitFor(() => {
    expect(listRules).toHaveBeenCalled();
  });
  await waitFor(() => {
    expect(screen.queryByText("Carregando despesas recorrentes…")).toBeNull();
  });
  calls.length = 0;
  listRules.mockClear();
  return view;
}

const cardOf = (id: string) => {
  const card = document.querySelector<HTMLElement>(`[data-rule-id="${id}"]`);
  if (!card) {
    throw new Error(`no card for ${id}`);
  }
  return card;
};

/** The support line is read as one text: the facts sit in boxes of their own and the "·" in the padding of the next one. */
const supportLines = (id: string) =>
  Array.from(cardOf(id).querySelectorAll("p")).map((line) =>
    (line.textContent ?? "").replace(WHITESPACE, " ").trim()
  );

const menuButton = (name: string, options: { hidden?: boolean } = {}) =>
  screen.getByRole("button", { name: `Mais ações para ${name}`, ...options });
const ruleItem = (verb: "Pausar" | "Retomar", name: string) =>
  screen.findByRole("menuitem", {
    hidden: true,
    name: `${verb} despesa recorrente ${name}`,
  });
const choose = async (
  user: ReturnType<typeof userEvent.setup>,
  verb: "Pausar" | "Retomar",
  name: string,
  options: { hidden?: boolean } = {}
) => {
  await user.click(menuButton(name, options));
  const item = await ruleItem(verb, name);
  await user.click(item);
  return item;
};
const newButton = () =>
  screen.getByRole("button", { name: "Nova despesa recorrente" });
const formIsGone = () =>
  waitFor(() => {
    expect(screen.queryByTestId("rule-form")).toBeNull();
  });

beforeEach(() => {
  connection.online = true;
  calls.length = 0;
  vi.spyOn(browserConnection, "isOnline").mockImplementation(
    () => connection.online
  );
  onChanged.mockImplementation(() => {
    calls.push("changed");
    return Promise.resolve();
  });
  createRule.mockResolvedValue(ruleOf("rule-new"));
  updateRule.mockImplementation(() => Promise.resolve({ rule: aluguel() }));
  archiveRule.mockImplementation(() =>
    Promise.resolve({ rule: aluguel({ status: "archived", version: 4 }) })
  );
  restoreRule.mockImplementation(() =>
    Promise.resolve({ rule: aluguel({ status: "active", version: 5 }) })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of [
    listRules,
    createRule,
    updateRule,
    archiveRule,
    restoreRule,
    onChanged,
  ]) {
    mock.mockReset();
  }
});

describe("the cards of the rules", () => {
  it("each card says frequency, category and one of the three next-occurrence lines, and leaves out group, payee, start and end", async () => {
    await renderLoaded([
      ruleOf("ativa", { payee: "Imobiliária Sol" }),
      ruleOf("encerrada", { nextOccurrenceOn: null }),
      ruleOf("pausada", {
        endsOn: "2027-06-01",
        nextOccurrenceOn: "2026-12-05",
        payee: "Imobiliária Sol",
        status: "archived",
      }),
    ]);
    const user = userEvent.setup();

    const identity = `${ruleFrequencyLabel("monthly")} · Aluguel e contas`;
    const ativa = within(cardOf("ativa"));
    expect(supportLines("ativa")).toContain(
      `${identity} · Próxima: ${formatCalendarDate("2026-12-05")}`
    );
    expect(ativa.queryByText("Pausada")).toBeNull();

    const encerrada = within(cardOf("encerrada"));
    expect(supportLines("encerrada")).toContain(
      `${identity} · Série encerrada`
    );
    expect(encerrada.queryByText(NEXT_TEXT)).toBeNull();

    await user.click(screen.getByRole("tab", { name: "Pausadas" }));
    const pausada = within(cardOf("pausada"));
    expect(supportLines("pausada")).toContain(
      `${identity} · Geração suspensa até retomar`
    );
    expect(pausada.getByText("Pausada")).toBeTruthy();

    expect(cardOf("pausada").textContent).not.toContain("Termina em");
    const leftOut = (id: string) => {
      const card = cardOf(id);
      expect(card.textContent).not.toContain(expenseGroupLabel("operational"));
      expect(card.textContent).not.toContain("Imobiliária Sol");
      expect(card.textContent).not.toContain("Começa em");
      expect(card.textContent).not.toContain(formatCalendarDate("2026-01-05"));
      expect(card.textContent).not.toContain(formatCalendarDate("2027-06-01"));
    };
    leftOut("pausada");
    await user.click(screen.getByRole("tab", { name: "Ativas" }));
    for (const id of ["ativa", "encerrada"]) {
      leftOut(id);
    }
  });

  it("a paused rule whose series ended says the series ended, not that the generation is suspended", async () => {
    await renderLoaded([
      ruleOf("pausada", { nextOccurrenceOn: null, status: "archived" }),
    ]);
    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));

    expect(supportLines("pausada")).toContain(
      `${ruleFrequencyLabel("monthly")} · Aluguel e contas · Série encerrada`
    );
    expect(cardOf("pausada").textContent).not.toContain("Geração suspensa");
  });
});

describe("which rules the list shows", () => {
  it("paused rules stay hidden until the Pausadas filter is chosen, and then only they show", async () => {
    await renderLoaded([
      ruleOf("ativa"),
      ruleOf("encerrada", { nextOccurrenceOn: null }),
      ruleOf("pausada", { status: "archived" }),
    ]);
    expect(document.querySelector('[data-rule-id="ativa"]')).not.toBeNull();
    expect(document.querySelector('[data-rule-id="encerrada"]')).not.toBeNull();
    expect(document.querySelector('[data-rule-id="pausada"]')).toBeNull();

    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));
    expect(document.querySelector('[data-rule-id="pausada"]')).not.toBeNull();
    expect(document.querySelector('[data-rule-id="ativa"]')).toBeNull();
    expect(document.querySelector('[data-rule-id="encerrada"]')).toBeNull();
  });

  it("with every rule paused the Ativas filter says so and Pausadas lists them", async () => {
    await renderLoaded([
      ruleOf("a", { status: "archived" }),
      ruleOf("b", { status: "archived" }),
    ]);
    expect(screen.getByText(emptyRulesText(2))).toBeTruthy();
    expect(emptyRulesText(2)).toBe(
      "Todas as despesas recorrentes estão pausadas."
    );
    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));
    expect(document.querySelector('[data-rule-id="a"]')).not.toBeNull();
    expect(document.querySelector('[data-rule-id="b"]')).not.toBeNull();
  });

  it("with the Pausadas filter on and no rule paused the list says none is paused", async () => {
    await renderLoaded([ruleOf("ativa")]);
    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));
    expect(screen.getByText(emptyRulesText(1, "archived"))).toBeTruthy();
    expect(emptyRulesText(1, "archived")).toBe(
      "Nenhuma despesa recorrente pausada."
    );
  });

  it("with no rule at all the list says there is none", async () => {
    await renderLoaded([]);
    expect(screen.getByText(emptyRulesText(0))).toBeTruthy();
    expect(emptyRulesText(0)).toBe("Nenhuma despesa recorrente.");
  });

  it("while the read is in flight the list says it is loading", () => {
    listRules.mockImplementation(() => new Promise(() => undefined));
    renderPanel();
    expect(screen.getByText("Carregando despesas recorrentes…")).toBeTruthy();
  });

  it("a failed read shows the error and Tentar novamente reads again", async () => {
    const failure = { code: "NOT_FOUND" };
    listRules.mockRejectedValueOnce(failure);
    listRules.mockResolvedValue({ rules: [ruleOf("ativa")] });
    renderPanel();

    await screen.findByText(
      withoutRetryAsk(expenseErrorMessage(failure, "rule-load"))
    );
    expect(listRules).toHaveBeenCalledTimes(1);

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => {
      expect(document.querySelector('[data-rule-id="ativa"]')).not.toBeNull();
    });
    expect(listRules).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText(
        withoutRetryAsk(expenseErrorMessage(failure, "rule-load"))
      )
    ).toBeNull();
  });
});

describe("creating and updating", () => {
  it("saving with no rule open creates once, the page list reloads before the rules, and the form closes", async () => {
    await renderLoaded([aluguel()]);
    const user = userEvent.setup();

    await user.click(newButton());
    expect((await screen.findByTestId("rule-form")).textContent).toContain(
      "nova"
    );
    await user.click(screen.getByRole("button", { name: "salvar" }));

    await screen.findByText("Recorrente criada.");
    expect(createRule).toHaveBeenCalledTimes(1);
    expect(createRule).toHaveBeenCalledWith({ ...SAVED_ENTRY, organizationId });
    expect(updateRule).not.toHaveBeenCalled();
    expect(calls).toEqual(["changed", "reload"]);
    await formIsGone();
  });

  it.each([
    [12, "Recorrente criada. 12\u00a0despesas lançadas."],
    [1, "Recorrente criada."],
  ])(
    "with %i occurrences launched by the server it says %s",
    async (generatedCount, notice) => {
      await renderLoaded([aluguel()]);
      createRule.mockResolvedValueOnce(ruleOf("rule-n", { generatedCount }));
      const user = userEvent.setup();

      await user.click(newButton());
      await user.click(await screen.findByRole("button", { name: "salvar" }));

      // the default normalizer would read the no-break space as a plain one
      await screen.findByText(notice, {
        normalizer: getDefaultNormalizer({ collapseWhitespace: false }),
      });
    }
  );

  it("saving an open rule updates it with the version the panel holds", async () => {
    await renderLoaded([aluguel()]);
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "Editar despesa recorrente Aluguel" })
    );
    expect((await screen.findByTestId("rule-form")).textContent).toContain(
      "Aluguel"
    );
    await user.click(screen.getByRole("button", { name: "salvar" }));

    await screen.findByText("Recorrente atualizada.");
    expect(updateRule).toHaveBeenCalledTimes(1);
    expect(updateRule).toHaveBeenCalledWith({
      amount: SAVED_ENTRY.amount,
      categoryId: SAVED_ENTRY.categoryId,
      description: SAVED_ENTRY.description,
      endsOn: SAVED_ENTRY.endsOn,
      expectedVersion: 3,
      id: "rule-a",
      organizationId,
      payee: SAVED_ENTRY.payee,
    });
    expect(createRule).not.toHaveBeenCalled();
    await formIsGone();
  });
});

describe("pausing and resuming", () => {
  it("pausing sends the version, turns every button off while it runs and hides the paused rule afterwards", async () => {
    await renderLoaded([aluguel(), internet()]);
    const held = deferred<{ rule: ExpenseRuleReadModel }>();
    archiveRule.mockReturnValueOnce(held.promise);
    const user = userEvent.setup();

    await choose(user, "Pausar", "Aluguel");

    await waitFor(() => {
      expect(within(cardOf("rule-a")).getByRole("status").textContent).toBe(
        "Pausando…"
      );
    });
    expect(archiveRule).toHaveBeenCalledWith({
      expectedVersion: 3,
      id: "rule-a",
      organizationId,
    });
    const buttons = [
      screen.getByRole("button", {
        name: "Editar despesa recorrente Aluguel",
      }),
      screen.getByRole("button", {
        name: "Editar despesa recorrente Internet",
      }),
      menuButton("Aluguel"),
      menuButton("Internet"),
      newButton(),
    ] as HTMLButtonElement[];
    expect(buttons.map((button) => button.disabled)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(within(cardOf("rule-b")).queryByRole("status")).toBeNull();

    serverHolds([aluguel({ status: "archived", version: 4 }), internet()]);
    held.resolve({
      rule: aluguel({ status: "archived", version: 4 }),
    });
    await screen.findByText("Recorrente pausada.");
    expect(document.querySelector('[data-rule-id="rule-a"]')).toBeNull();
    expect((newButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("resuming sends the version and the card says Retomando… while it runs", async () => {
    await renderLoaded([aluguel({ status: "archived", version: 4 })]);
    const held = deferred<{ rule: ExpenseRuleReadModel }>();
    restoreRule.mockReturnValueOnce(held.promise);
    const user = userEvent.setup();

    await user.click(screen.getByRole("tab", { name: "Pausadas" }));
    await choose(user, "Retomar", "Aluguel");

    await waitFor(() => {
      expect(within(cardOf("rule-a")).getByRole("status").textContent).toBe(
        "Retomando…"
      );
    });
    expect(restoreRule).toHaveBeenCalledWith({
      expectedVersion: 4,
      id: "rule-a",
      organizationId,
    });
    expect(archiveRule).not.toHaveBeenCalled();

    held.resolve({ rule: aluguel({ status: "active", version: 5 }) });
    await screen.findByText("Recorrente retomada. Próxima em 05/12/2026.");
  });
});

describe("what a result does to the list and to the form", () => {
  it("a plain failure reloads nothing and the form stays open with the message inside it", async () => {
    await renderLoaded([aluguel()]);
    const failure = new Error("x");
    createRule.mockRejectedValueOnce(failure);
    const user = userEvent.setup();

    await user.click(newButton());
    await user.click(await screen.findByRole("button", { name: "salvar" }));

    const form = await screen.findByTestId("rule-form");
    await waitFor(() => {
      expect(form.textContent).toContain(
        expenseErrorMessage(failure, "rule-save")
      );
    });
    expect(form.isConnected).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
    expect(listRules).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("a conflict reloads the page list and the rules, the form closes and the list says it", async () => {
    await renderLoaded([aluguel()]);
    const failure = { code: "CONFLICT" };
    createRule.mockRejectedValueOnce(failure);
    const user = userEvent.setup();

    await user.click(newButton());
    await user.click(await screen.findByRole("button", { name: "salvar" }));

    await formIsGone();
    expect(calls).toEqual(["changed", "reload"]);
    expect(
      screen.getByText(expenseErrorMessage(failure, "rule-save"))
    ).toBeTruthy();
  });
});

describe("pausing the rule that is open in the form", () => {
  it("pausing it closes the form", async () => {
    await renderLoaded([aluguel(), internet()]);
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "Editar despesa recorrente Aluguel" })
    );
    await screen.findByTestId("rule-form");
    await choose(user, "Pausar", "Aluguel", { hidden: true });

    await waitFor(() => {
      expect(archiveRule).toHaveBeenCalledTimes(1);
    });
    await formIsGone();
  });

  it("pausing another rule leaves the form open", async () => {
    await renderLoaded([aluguel(), internet()]);
    archiveRule.mockImplementationOnce(() =>
      Promise.resolve({ rule: internet({ status: "archived", version: 2 }) })
    );
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "Editar despesa recorrente Aluguel" })
    );
    const form = await screen.findByTestId("rule-form");
    await choose(user, "Pausar", "Internet", { hidden: true });

    await waitFor(() => {
      expect(archiveRule).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(calls).toEqual(["changed", "reload"]);
    });
    expect(form.isConnected).toBe(true);
    expect(form.textContent).toContain("Aluguel");
  });
});

describe("without a connection", () => {
  it("pausing and saving send nothing and the pause item says it is off", async () => {
    connection.online = false;
    await renderLoaded([aluguel()]);
    const user = userEvent.setup();

    await user.click(
      screen.getByRole("button", { name: "Editar despesa recorrente Aluguel" })
    );
    await screen.findByTestId("rule-form");
    await user.click(screen.getByRole("button", { name: "salvar" }));
    await user.click(screen.getByRole("button", { name: "cancelar" }));
    await formIsGone();

    await user.click(menuButton("Aluguel"));
    const pause = await ruleItem("Pausar", "Aluguel");
    expect(pause.getAttribute("aria-disabled")).toBe("true");
    await user.click(pause);
    await user.keyboard("{Escape}");
    await user.click(newButton());
    await user.click(await screen.findByRole("button", { name: "salvar" }));

    expect(createRule).not.toHaveBeenCalled();
    expect(updateRule).not.toHaveBeenCalled();
    expect(archiveRule).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(listRules).not.toHaveBeenCalled();
  });
});
