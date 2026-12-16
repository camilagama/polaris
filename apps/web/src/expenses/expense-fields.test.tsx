// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  type RenderResult,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ExpenseCategorySelect,
  ExpenseTextField,
  ListNote,
  LoadError,
} from "./expense-fields";

const DESCRIPTION_LABEL = /^Descrição/;
const MIN_HEIGHT_CLASS = /min-h-/;
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;
const FIELD_ID = "expense-category";
const PLACEHOLDER = "Escolha uma categoria";

const OTHER_ID = "f0000000-0000-4000-8000-000000000001";
const COMMERCIAL_ID = "f0000000-0000-4000-8000-000000000002";
const OPERATIONAL_ID = "f0000000-0000-4000-8000-000000000003";
const OTHER_SECOND_ID = "f0000000-0000-4000-8000-000000000004";

function makeCategory(
  id: string,
  name: string,
  groupKey: ExpenseCategoryReadModel["groupKey"],
  status: "active" | "archived" = "active"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-11-01T00:00:00.000Z" : null,
    groupKey,
    id,
    name,
    status,
    systemKey: null,
  } as ExpenseCategoryReadModel;
}

const CATEGORIES = [
  makeCategory(OTHER_ID, "Diversos", "other"),
  makeCategory(COMMERCIAL_ID, "Comissões", "commercial"),
  makeCategory(OPERATIONAL_ID, "Frete", "operational", "archived"),
  makeCategory(OTHER_SECOND_ID, "Brindes", "other"),
];

afterEach(cleanup);

function renderSelect(
  props: Partial<Parameters<typeof ExpenseCategorySelect>[0]> = {}
): RenderResult & { onChange: ReturnType<typeof vi.fn> } {
  const onChange = vi.fn();
  const view = render(
    <ExpenseCategorySelect
      categories={CATEGORIES}
      id={FIELD_ID}
      label="Categoria"
      onChange={onChange}
      placeholder={PLACEHOLDER}
      value=""
      {...props}
    />
  );
  return { ...view, onChange };
}

function combobox(): HTMLElement {
  return screen.getByRole("combobox", { name: "Categoria" });
}

async function openSelect(user: ReturnType<typeof userEvent.setup>) {
  await user.click(combobox());
  await screen.findAllByRole("option", {}, SLOW_FIND);
}

describe("ExpenseCategorySelect fechado", () => {
  it("o seletor tem o nome Categoria; sem valor mostra o texto de apoio, com valor mostra o nome (a arquivada com o aviso)", () => {
    const empty = renderSelect({ value: "" });
    expect(combobox().textContent).toContain(PLACEHOLDER);
    empty.unmount();

    const active = renderSelect({ value: COMMERCIAL_ID });
    expect(combobox().textContent).toContain("Comissões");
    expect(combobox().textContent).not.toContain(PLACEHOLDER);
    active.unmount();

    renderSelect({ value: OPERATIONAL_ID });
    expect(combobox().textContent).toContain("Frete (arquivada)");
  });
});

describe("ExpenseCategorySelect aberto", () => {
  it("mostra os grupos na ordem fixa, só os que têm categoria, cada categoria sob o seu grupo", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderSelect();
    await openSelect(user);

    const groups = screen.getAllByRole("group");
    const names = groups.map((group) => {
      const labelId = group.getAttribute("aria-labelledby");
      return labelId ? document.getElementById(labelId)?.textContent : null;
    });
    expect(names).toEqual([
      "Comercial",
      "Operacional/Administrativa",
      "Outras",
    ]);
    expect(screen.queryByText("Financeira")).toBeNull();
    expect(screen.queryByText("Impostos")).toBeNull();

    const optionNames = (group: HTMLElement) =>
      within(group)
        .getAllByRole("option")
        .map((option) => option.textContent);
    const [commercial, operational, other] = groups as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(optionNames(commercial)).toEqual(["Comissões"]);
    expect(optionNames(operational)).toEqual(["Frete (arquivada)"]);
    expect(optionNames(other)).toEqual(["Diversos", "Brindes"]);
    expect(screen.getAllByRole("option")).toHaveLength(CATEGORIES.length);
  });

  it("sem valor nenhuma opção está marcada; com valor só a opção dele", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const empty = renderSelect({ value: "" });
    await openSelect(user);
    const marked = (): (string | null)[] =>
      screen
        .getAllByRole("option")
        .map((option) => option.getAttribute("aria-selected"));
    expect(marked()).toHaveLength(CATEGORIES.length);
    expect(marked().every((state) => state === "false")).toBe(true);
    expect(screen.queryByRole("option", { name: PLACEHOLDER })).toBeNull();
    empty.unmount();
    cleanup();

    renderSelect({ value: COMMERCIAL_ID });
    await openSelect(user);
    const selected = screen
      .getAllByRole("option")
      .filter((option) => option.getAttribute("aria-selected") === "true");
    expect(selected.map((option) => option.textContent)).toEqual(["Comissões"]);
  });

  it("clicar numa opção chama onChange uma vez com o id da categoria", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    const { onChange } = renderSelect();
    await openSelect(user);
    await user.click(screen.getByRole("option", { name: "Brindes" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(OTHER_SECOND_ID);
  });
});

describe("ExpenseCategorySelect: erro e desligado", () => {
  it("com erro liga o aviso ao seletor; sem erro não há atributo nem aviso", () => {
    const withError = renderSelect({ error: "Escolha uma categoria." });
    expect(combobox().getAttribute("aria-invalid")).toBe("true");
    expect(combobox().getAttribute("aria-describedby")).toBe(
      `${FIELD_ID}-error`
    );
    const alert = screen.getByRole("alert");
    expect(alert.id).toBe(`${FIELD_ID}-error`);
    expect(alert.textContent).toContain("Escolha uma categoria.");
    withError.unmount();

    renderSelect();
    expect(combobox().getAttribute("aria-invalid")).toBeNull();
    expect(combobox().getAttribute("aria-describedby")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("desligado, o seletor não abre", async () => {
    const user = userEvent.setup();
    renderSelect({ disabled: true });
    const trigger = combobox();
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });
});

describe("ExpenseTextField", () => {
  function renderText(
    props: Partial<Parameters<typeof ExpenseTextField>[0]> = {}
  ) {
    const onChange = vi.fn();
    const view = render(
      <ExpenseTextField
        id="expense-description"
        label="Descrição"
        onChange={onChange}
        value=""
        {...props}
      />
    );
    return { ...view, onChange };
  }

  function input(): HTMLInputElement {
    return screen.getByLabelText(DESCRIPTION_LABEL) as HTMLInputElement;
  }

  it("liga o rótulo ao campo e descreve por erro e ajuda, nessa ordem, só com o que existe", () => {
    const id = "expense-description";
    const cases: {
      expected: string | null;
      invalid: string | null;
      props: { error?: string; hint?: string };
    }[] = [
      { expected: null, invalid: null, props: {} },
      { expected: `${id}-error`, invalid: "true", props: { error: "Falta." } },
      {
        expected: `${id}-hint`,
        invalid: null,
        props: { hint: "Ex.: aluguel" },
      },
      {
        expected: `${id}-error ${id}-hint`,
        invalid: "true",
        props: { error: "Falta.", hint: "Ex.: aluguel" },
      },
    ];
    for (const { expected, invalid, props } of cases) {
      const view = renderText(props);
      expect(input().id).toBe(id);
      expect(input().getAttribute("aria-describedby")).toBe(expected);
      expect(input().getAttribute("aria-invalid")).toBe(invalid);
      view.unmount();
    }
  });

  it("o erro e a ajuda aparecem com os ids que o campo aponta", () => {
    renderText({ error: "Falta.", hint: "Ex.: aluguel" });
    expect(screen.getByRole("alert").id).toBe("expense-description-error");
    expect(screen.getByText("Ex.: aluguel").id).toBe(
      "expense-description-hint"
    );
  });

  it("repassa autocomplete desligado, name, maxLength, inputMode, placeholder e disabled ao campo", () => {
    renderText({
      disabled: true,
      inputMode: "decimal",
      maxLength: 40,
      name: "description",
      placeholder: "Ex.: aluguel",
    });
    expect(input().getAttribute("autocomplete")).toBe("off");
    expect(input().name).toBe("description");
    expect(input().maxLength).toBe(40);
    expect(input().getAttribute("inputmode")).toBe("decimal");
    expect(input().placeholder).toBe("Ex.: aluguel");
    expect(input().disabled).toBe(true);
  });

  it("digitar chama onChange com o evento que traz o texto digitado", async () => {
    const user = userEvent.setup();
    const typed: string[] = [];
    renderText({ onChange: (event) => typed.push(event.target.value) });
    await user.type(input(), "A");

    expect(typed).toEqual(["A"]);
  });

  it("a marca Opcional aparece só com optional, dentro do rótulo; o addon só quando dado", () => {
    const plain = renderText();
    expect(screen.queryByText("Opcional")).toBeNull();
    expect(screen.queryByText("R$")).toBeNull();
    plain.unmount();

    renderText({ addon: "R$", optional: true });
    const label = screen.getByText("Opcional").closest("label");
    expect(label).not.toBeNull();
    expect((label as HTMLLabelElement).htmlFor).toBe("expense-description");
    expect(screen.getByText("R$")).toBeTruthy();
  });
});

describe("LoadError", () => {
  const MESSAGE = "Não foi possível ler as despesas. Tente novamente.";
  const MID_MESSAGE = "Falhou. Tente novamente. A conexão caiu.";

  it("tira só o Tente novamente. do fim da mensagem; um no meio da frase fica inteiro", () => {
    const closing = render(<LoadError message={MESSAGE} onRetry={vi.fn()} />);
    const text = screen.getByRole("alert").textContent ?? "";
    expect(text).toBe("Não foi possível ler as despesas.Tentar novamente");
    expect(text).not.toContain("Tente novamente");
    closing.unmount();

    render(<LoadError message={MID_MESSAGE} onRetry={vi.fn()} />);
    expect(screen.getByText(MID_MESSAGE)).toBeTruthy();
  });

  it("clicar em Tentar novamente chama onRetry uma vez", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<LoadError message={MESSAGE} onRetry={onRetry} />);
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("ocupado, o botão fica desligado e o clique não chama onRetry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<LoadError busy message={MESSAGE} onRetry={onRetry} />);
    const button = screen.getByRole("button", { name: "Tentar novamente" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await user.click(button);

    expect(onRetry).not.toHaveBeenCalled();
  });
});

describe("ListNote", () => {
  it("reading: a status that says the wait once, with the three bars of NoteLinesSkeleton", () => {
    const { container } = render(
      <ListNote loading>Carregando as regras…</ListNote>
    );
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.textContent).toBe("Carregando as regras…");
    const lines = container.querySelector('[data-slot="note-lines-skeleton"]');
    expect(lines).not.toBeNull();
    expect(lines?.getAttribute("aria-hidden")).toBe("true");
    expect(lines?.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
  });

  it("read: the note is a paragraph with no skeleton and no status", () => {
    const { container } = render(<ListNote>Nenhuma regra.</ListNote>);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.getByText("Nenhuma regra.").tagName).toBe("P");
  });

  it("read: the sentence is body text at 14/20, not support text at 13/18", () => {
    render(<ListNote>Nenhuma regra.</ListNote>);
    const classes = screen.getByText("Nenhuma regra.").classList;
    expect(classes.contains("text-sm")).toBe(true);
    expect(classes.contains("text-support")).toBe(false);
  });

  it("the loading box and the sentence reserve the same height at each width", () => {
    const { container } = render(
      <>
        <ListNote loading>Carregando as regras…</ListNote>
        <ListNote>Nenhuma regra.</ListNote>
      </>
    );
    const reserved = (element: Element | null) =>
      [...(element?.classList ?? [])].filter((name) =>
        MIN_HEIGHT_CLASS.test(name)
      );
    const loading = reserved(container.querySelector('[role="status"]'));
    const sentence = reserved(screen.getByText("Nenhuma regra."));
    expect(loading).toEqual(["min-h-[5.5rem]", "md:min-h-[4.25rem]"]);
    expect(sentence).toEqual(["min-h-[5.5rem]", "md:min-h-0"]);
  });
});
