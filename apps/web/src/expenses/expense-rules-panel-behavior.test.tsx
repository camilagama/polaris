// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";
import { expenseErrorMessage } from "./expense-errors";
import { ExpenseRulesPanel } from "./expense-rules-panel";

const api = vi.hoisted(() => ({
  archiveRule: vi.fn(),
  createRule: vi.fn(),
  listRules: vi.fn(),
  restoreRule: vi.fn(),
  updateRule: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: api } }));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.setConfig({ testTimeout: 20_000 });

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const SLOW_FIND = { timeout: 10_000 };
const TODAY = "2026-12-01";
const STARTS_BUTTON = /^Começa em,/;
const LOADING = "Carregando despesas recorrentes…";
const NONE = "Nenhuma despesa recorrente.";
const FRETE_ID = "f0000000-0000-4000-8000-000000000041";

const CATEGORIES = [
  {
    archivedAt: null,
    groupKey: "operational",
    id: FRETE_ID,
    name: "Frete",
    status: "active",
    systemKey: null,
  } as ExpenseCategoryReadModel,
];

function ruleOf(id: string, rest: Partial<ExpenseRuleReadModel> = {}) {
  return {
    amount: "10.00",
    categoryGroup: "operational",
    categoryId: FRETE_ID,
    categoryName: "Frete",
    description: "Aluguel",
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

const paused = () =>
  ruleOf("rule-p", { description: "Seguro", status: "archived" });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const never = () => new Promise<never>(() => undefined);

const noAnswer = () => new TypeError("Failed to fetch");
const conflict = () =>
  Object.assign(new Error("version_conflict"), {
    code: "CONFLICT",
    data: { reason: "version_conflict" },
    status: 409,
  });

const onChanged = () => Promise.resolve();

function Panel() {
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h2 ref={title} tabIndex={-1}>
        Despesas
      </h2>
      <ExpenseRulesPanel
        categories={CATEGORIES}
        enabled
        onChanged={onChanged}
        organizationId="org_1"
        titleRef={title}
        today={TODAY}
      />
    </>
  );
}

async function renderLoaded(rules: ExpenseRuleReadModel[]) {
  api.listRules.mockResolvedValueOnce({ rules });
  render(<Panel />);
  await waitFor(() => {
    expect(screen.queryByText(LOADING)).toBeNull();
  });
}

type User = ReturnType<typeof userEvent.setup>;

const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const newButton = () => button("Nova despesa recorrente");
const editButton = () => button("Editar despesa recorrente Aluguel");
const card = (id: string) => document.querySelector(`[data-rule-id="${id}"]`);
const description = () => screen.getByLabelText<HTMLInputElement>("Descrição");
const dialog = () => screen.getByRole("dialog");
const dialogIsGone = () =>
  waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });

async function openNew(user: User) {
  await user.click(newButton());
  await screen.findByRole("dialog");
}

/** Fills what a new rule asks for; the frequency and the start date come filled. */
async function fillNew(user: User) {
  await openNew(user);
  await user.type(screen.getByLabelText("Valor de cada ocorrência"), "10,00");
  await user.click(screen.getByRole("combobox", { name: "Categoria" }));
  await user.click(
    await screen.findByRole("option", { name: "Frete" }, SLOW_FIND)
  );
  await user.type(description(), "Internet");
}

const create = (user: User) => user.click(button("Criar despesa recorrente"));

async function choose(user: User, verb: "Pausar" | "Retomar") {
  await user.click(button("Mais ações para Aluguel"));
  await user.click(
    await screen.findByRole(
      "menuitem",
      {
        hidden: true,
        name: `${verb} despesa recorrente Aluguel`,
      },
      SLOW_FIND
    )
  );
}

beforeEach(() => {
  vi.spyOn(browserConnection, "isOnline").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
});

describe("o que a lista diz enquanto lê e quando a leitura falha", () => {
  it("na primeira leitura não afirma que não há despesa recorrente", () => {
    api.listRules.mockImplementation(never);
    render(<Panel />);

    expect(screen.getByText(LOADING)).toBeTruthy();
    expect(screen.queryByText(NONE)).toBeNull();
  });

  it("com a leitura falha e nada na lista, mostra o erro e não uma lista vazia", async () => {
    api.listRules.mockRejectedValueOnce(noAnswer());
    render(<Panel />);

    await screen.findByRole("button", { name: "Tentar novamente" });

    expect(screen.queryByText(NONE)).toBeNull();
  });

  it("ao reler com a lista na tela, não volta ao estado de carregando", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    api.archiveRule.mockResolvedValueOnce({
      rule: ruleOf("rule-b", { status: "archived" }),
    });
    api.listRules.mockImplementationOnce(never);

    await choose(userEvent.setup(), "Pausar");
    await waitFor(() => {
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    });

    expect(card("rule-a")).not.toBeNull();
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  it("quando Tentar novamente dá certo, o foco vai ao título da tela", async () => {
    api.listRules.mockRejectedValueOnce(noAnswer());
    render(<Panel />);
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    api.listRules.mockResolvedValueOnce({ rules: [ruleOf("rule-a")] });

    retry.focus();
    await userEvent.setup().click(retry);

    await waitFor(() => {
      expect(card("rule-a")).not.toBeNull();
    });
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Despesas" })
    );
  });
});

describe("as contagens e a lista vazia de cada filtro", () => {
  it("cada filtro conta só as despesas que mostra", async () => {
    await renderLoaded([ruleOf("rule-a"), ruleOf("rule-b"), paused()]);
    expect(screen.getByText("2 despesas recorrentes")).toBeTruthy();

    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));

    expect(screen.getByText("1 despesa recorrente")).toBeTruthy();
  });

  it("um filtro sem nenhuma não desenha a lista com zero", async () => {
    await renderLoaded([ruleOf("rule-a")]);

    await userEvent
      .setup()
      .click(screen.getByRole("tab", { name: "Pausadas" }));

    expect(
      screen.getByText("Nenhuma despesa recorrente pausada.")
    ).toBeTruthy();
    expect(screen.queryByText("0 despesas recorrentes")).toBeNull();
  });
});

describe("a lista mostra o que o servidor gravou mesmo se a releitura falhar", () => {
  it("depois de criar, a nova aparece", async () => {
    await renderLoaded([]);
    api.createRule.mockResolvedValueOnce(
      ruleOf("rule-n", { description: "Internet" })
    );
    api.listRules.mockRejectedValueOnce(noAnswer());
    const user = userEvent.setup();
    await fillNew(user);

    await create(user);

    await screen.findByText("Recorrente criada.");
    await screen.findByRole("button", {
      hidden: true,
      name: "Tentar novamente",
    });
    expect(card("rule-n")).not.toBeNull();
  });

  it("depois de editar, o valor novo aparece", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    api.updateRule.mockResolvedValueOnce({
      rule: ruleOf("rule-a", { amount: "99.00", version: 2 }),
    });
    api.listRules.mockRejectedValueOnce(noAnswer());
    const user = userEvent.setup();
    await user.click(editButton());
    await screen.findByRole("dialog");

    await user.click(button("Salvar alterações"));

    await screen.findByText("Recorrente atualizada.");
    await screen.findByRole("button", {
      hidden: true,
      name: "Tentar novamente",
    });
    expect(card("rule-a")?.textContent).toContain("99,00");
  });

  it("depois de pausar, ela sai das ativas", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    api.archiveRule.mockResolvedValueOnce({
      rule: ruleOf("rule-a", { status: "archived", version: 2 }),
    });
    api.listRules.mockRejectedValueOnce(noAnswer());

    await choose(userEvent.setup(), "Pausar");

    await screen.findByText("Recorrente pausada.");
    await screen.findByRole("button", {
      hidden: true,
      name: "Tentar novamente",
    });
    expect(card("rule-a")).toBeNull();
  });
});

describe("o que o aviso diz", () => {
  it("num conflito sem releitura, não diz que a tela foi atualizada", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    const failure = conflict();
    api.archiveRule.mockRejectedValueOnce(failure);
    api.listRules.mockRejectedValueOnce(noAnswer());
    const short = expenseErrorMessage(failure, "rule-archive", false);
    expect(short).not.toBe(expenseErrorMessage(failure, "rule-archive"));

    await choose(userEvent.setup(), "Pausar");
    await screen.findByRole("button", { name: "Tentar novamente" });

    expect(screen.getByText(short)).toBeTruthy();
  });

  it("ao retomar uma série encerrada, não promete próxima data", async () => {
    await renderLoaded([ruleOf("rule-a", { status: "archived" })]);
    api.restoreRule.mockResolvedValueOnce({
      rule: ruleOf("rule-a", { nextOccurrenceOn: null, version: 2 }),
    });
    api.listRules.mockResolvedValueOnce({
      rules: [ruleOf("rule-a", { nextOccurrenceOn: null, version: 2 })],
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Pausadas" }));

    await choose(user, "Retomar");

    expect(await screen.findByText("Recorrente retomada.")).toBeTruthy();
  });

  it("o erro de um comando anterior não aparece num formulário recém-aberto", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    const failure = Object.assign(new Error("bad"), {
      code: "BAD_REQUEST",
      status: 400,
    });
    api.archiveRule.mockRejectedValueOnce(failure);
    const message = expenseErrorMessage(failure, "rule-archive");
    const user = userEvent.setup();
    await choose(user, "Pausar");
    await screen.findByText(message);

    await openNew(user);

    expect(within(dialog()).queryByText(message)).toBeNull();
  });
});

describe("o formulário aberto pelo painel", () => {
  it("oferece as categorias da loja e começa hoje", async () => {
    await renderLoaded([]);
    const user = userEvent.setup();
    await openNew(user);

    expect(
      screen
        .getByRole("button", { name: STARTS_BUTTON })
        .getAttribute("aria-label")
    ).toBe("Começa em, 01/12/2026");
    await user.click(screen.getByRole("combobox", { name: "Categoria" }));
    expect(
      await screen.findByRole("option", { name: "Frete" }, SLOW_FIND)
    ).toBeTruthy();
  });

  it("enquanto cria, diz Salvando, trava os campos e não fecha com Esc", async () => {
    await renderLoaded([]);
    api.createRule.mockImplementation(never);
    const user = userEvent.setup();
    await fillNew(user);

    await create(user);

    const submit = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Salvando…",
    });
    expect(submit.disabled).toBe(true);
    expect(description().disabled).toBe(true);
    expect(
      screen.getByLabelText<HTMLInputElement>("Valor de cada ocorrência")
        .disabled
    ).toBe(true);
    expect(button("Cancelar").disabled).toBe(true);
    await user.keyboard("{Escape}");
    expect(dialog().hasAttribute("data-open")).toBe(true);
  });

  it("enquanto salva uma edição, diz Salvando", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    api.updateRule.mockImplementation(never);
    const user = userEvent.setup();
    await user.click(editButton());
    await screen.findByRole("dialog");

    await user.click(button("Salvar alterações"));

    expect(
      await screen.findByRole("button", { name: "Salvando…" })
    ).toBeTruthy();
  });

  it("fechado com Esc, guarda o que foi digitado", async () => {
    await renderLoaded([]);
    const user = userEvent.setup();
    await openNew(user);
    await user.type(description(), "Metade");
    await user.keyboard("{Escape}");
    await dialogIsGone();

    await openNew(user);

    expect(description().value).toBe("Metade");
  });

  it("Cancelar joga fora o que foi digitado", async () => {
    await renderLoaded([]);
    const user = userEvent.setup();
    await openNew(user);
    await user.type(description(), "Metade");
    await user.click(button("Cancelar"));
    await dialogIsGone();

    await openNew(user);

    expect(description().value).toBe("");
  });

  it("ao fechar a edição, o foco volta ao Editar da mesma despesa", async () => {
    await renderLoaded([
      ruleOf("rule-i", { description: "Internet" }),
      ruleOf("rule-a"),
    ]);
    const user = userEvent.setup();
    await user.click(editButton());
    await screen.findByRole("dialog");

    await user.click(button("Cancelar"));
    await dialogIsGone();

    await waitFor(() => {
      expect(document.activeElement?.getAttribute("aria-label")).toBe(
        "Editar despesa recorrente Aluguel"
      );
    });
  });
});

describe("enquanto um comando roda", () => {
  it("o filtro Ativas e Pausadas não muda", async () => {
    await renderLoaded([ruleOf("rule-a")]);
    const held = deferred<{ rule: ExpenseRuleReadModel }>();
    api.archiveRule.mockReturnValueOnce(held.promise);
    const user = userEvent.setup();
    await choose(user, "Pausar");
    await screen.findByText("Pausando…");

    await user.click(screen.getByRole("tab", { name: "Pausadas" }));

    expect(
      screen.getByRole("tab", { name: "Ativas" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(card("rule-a")).not.toBeNull();
  });
});
