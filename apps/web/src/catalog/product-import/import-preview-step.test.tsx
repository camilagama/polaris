// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LimitHelpView } from "../../subscription/limit-help-model";
import type { ImportReadyRow, ImportSourceCells } from "../product-import-rows";
import { IMPORT_OFFLINE_ID } from "./import-frame";
import type { ImportPlan } from "./import-model";
import { ImportPreviewStep } from "./import-preview-step";

/**
 * Step 2: what happens to each row of the file before anything is written. It starts on the filter that asks for
 * attention, and "Importar" is never hidden: it is kept off, with the reason it points at, when there is nothing to
 * send or no connection.
 */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ASK_OWNER: LimitHelpView = { action: "ask_owner", usage: null };
const OFFLINE_ID = IMPORT_OFFLINE_ID;
const NOTHING_REFUSED = "Nenhuma linha do arquivo pode entrar.";
const NO_ROWS = "O arquivo não tem linhas abaixo do cabeçalho.";
const OPENING_STOCK = /O estoque informado é de abertura/;
const OWNER_SENTENCE = "Fale com o dono da loja para mudar o plano.";
const SHOW_MORE = /Mostrar mais/;
const MORE_THAN_200 = /São mais de 200 produtos/;
const NO_CATEGORY_NOTE = /entram? sem categoria/;
const DURATION = / leva /;
const TWO_PRODUCTS_DURATION = /^Importar 2 produtos leva /;
const LEMOS = /Lemos/;
const UNUSED = /não é usada/;
const CABEM = /Cabem 3 no seu plano\. Entram as 3 primeiras; 2 ficam de fora\./;
const IMPORT_BUTTON = /^Importar \d+ produtos?$/;

const source = (name: string, category = ""): ImportSourceCells => ({
  category,
  description: "",
  listPrice: "",
  name,
  quantity: "",
  unitCost: "",
});

const ready = (
  n: number,
  overrides: Partial<ImportReadyRow> = {}
): ImportReadyRow => ({
  categoryId: null,
  description: null,
  initialStock: null,
  listPrice: null,
  name: `Produto ${n}`,
  rowNumber: n,
  source: source(`Produto ${n}`),
  ...overrides,
});

const refused = (n: number) => ({
  errors: [{ column: "name" as const, message: "Informe o nome." }],
  rowNumber: n,
  source: source(`Erro ${n}`),
});

const emptyPlan = (overrides: Partial<ImportPlan> = {}): ImportPlan => ({
  aliasedHeaders: [],
  categoryWarningRows: new Set(),
  duplicates: [],
  existing: [],
  ignoredHeaders: [],
  overLimit: [],
  refused: [],
  room: null,
  sources: new Map(),
  toSend: [],
  total: 0,
  ...overrides,
});

const planOf = (toSend: readonly ImportReadyRow[], extra = {}) =>
  emptyPlan({ toSend, total: toSend.length, ...extra });

const mixedPlan = () =>
  emptyPlan({
    categoryWarningRows: new Set([4]),
    existing: [ready(3)],
    overLimit: [ready(7)],
    refused: [refused(2)],
    toSend: [
      ready(4, { source: source("Produto 4", "Bijuterias") }),
      ready(5),
      ready(6),
    ],
    total: 6,
  });

interface Handlers {
  onBack?: () => void;
  onConfirm?: () => void;
}

function draw(
  plan: ImportPlan,
  props: Handlers & { limitHelp?: LimitHelpView | null; online?: boolean } = {}
) {
  const onBack = props.onBack ?? vi.fn();
  const onConfirm = props.onConfirm ?? vi.fn();
  const online = props.online ?? true;
  render(
    <ImportPreviewStep
      bodyRef={createRef<HTMLDivElement>()}
      limitHelp={props.limitHelp ?? null}
      offline={online ? null : <p id={OFFLINE_ID}>sem conexão</p>}
      onBack={onBack}
      onConfirm={onConfirm}
      online={online}
      plan={plan}
    />
  );
  return { onBack, onConfirm };
}

const tabNames = () =>
  screen.getAllByRole("tab").map((tab) => tab.textContent ?? "");

const bodyRows = () =>
  screen.getAllByRole("row").filter((line) => !line.closest("thead"));

const importButton = () => screen.getByRole("button", { name: IMPORT_BUTTON });

describe("ImportPreviewStep: the counts and the filters", () => {
  it("counts the rows, offers the filters that have rows and starts on Com erro", () => {
    draw(mixedPlan());
    expect(screen.getByText("6 linhas no arquivo")).toBeTruthy();
    expect(screen.getByText("3 vão entrar")).toBeTruthy();
    expect(screen.getByText("1 já existe (fica como está)")).toBeTruthy();
    expect(screen.getByText("1 com erro (não entra)")).toBeTruthy();
    expect(
      screen.getByText("1 além do limite do plano (fica de fora)")
    ).toBeTruthy();
    expect(tabNames()).toEqual([
      "Todas (6)",
      "Com erro (1)",
      "Já existem (1)",
      "Sem categoria (1)",
      "Fora do limite (1)",
    ]);
    expect(
      screen
        .getByRole("tab", { name: "Com erro (1)" })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("table", { name: "Linhas do arquivo: Com erro" })
    ).toBeTruthy();
    expect(bodyRows()).toHaveLength(1);
    expect(importButton().textContent).toBe("Importar 3 produtos");
  });

  it("starts on Todas and offers no other tab when the file has no problem", () => {
    draw(planOf([ready(2), ready(3)]));
    expect(tabNames()).toEqual(["Todas (2)"]);
    expect(
      screen
        .getByRole("tab", { name: "Todas (2)" })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("table", { name: "Linhas do arquivo: Todas" })
    ).toBeTruthy();
    expect(bodyRows()).toHaveLength(2);
  });

  it("goes back to twenty rows when the filter changes and comes back to Todas", async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: 30 }, (_, index) => ready(index + 3));
    draw(emptyPlan({ refused: [refused(2)], toSend: rows, total: 31 }));
    await user.click(screen.getByRole("tab", { name: "Todas (31)" }));
    expect(bodyRows()).toHaveLength(20);
    await user.click(screen.getByRole("button", { name: SHOW_MORE }));
    expect(bodyRows()).toHaveLength(31);
    await user.click(screen.getByRole("tab", { name: "Com erro (1)" }));
    expect(bodyRows()).toHaveLength(1);
    await user.click(screen.getByRole("tab", { name: "Todas (31)" }));
    expect(bodyRows()).toHaveLength(20);
    expect(
      screen.getByRole("button", { name: "Mostrar mais 11 de 11" })
    ).toBeTruthy();
  });
});

describe("ImportPreviewStep: the button that imports", () => {
  it("calls onConfirm once, online with rows, and the button is on", async () => {
    const user = userEvent.setup();
    const { onBack, onConfirm } = draw(planOf([ready(2), ready(3), ready(4)]));
    const button = importButton();
    expect(button.getAttribute("aria-disabled")).toBeNull();
    await user.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps it off, focusable and pointing at the reason, when no row can enter", async () => {
    const user = userEvent.setup();
    const { onBack, onConfirm } = draw(
      emptyPlan({ refused: [refused(2)], total: 1 })
    );
    const button = importButton();
    expect(button.textContent).toBe("Importar 0 produtos");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    const reason = screen.getByText(NOTHING_REFUSED);
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
    expect(reason.id).not.toBe("");
    await user.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("says the file has no rows under the header when the total is zero", async () => {
    const user = userEvent.setup();
    const { onBack, onConfirm } = draw(emptyPlan());
    const reason = screen.getByText(NO_ROWS);
    expect(screen.queryByText(NOTHING_REFUSED)).toBeNull();
    const button = importButton();
    expect(button.getAttribute("aria-describedby")).toBe(reason.id);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(screen.queryByRole("table")).toBeNull();
    await user.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("keeps it off with the offline notice as the reason, and does not call onConfirm", async () => {
    const user = userEvent.setup();
    const { onBack, onConfirm } = draw(planOf([ready(2), ready(3), ready(4)]), {
      online: false,
    });
    const button = importButton();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.getAttribute("aria-describedby")).toBe(OFFLINE_ID);
    expect(document.getElementById(OFFLINE_ID)).not.toBeNull();
    await user.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("says offline before no rows when both are true", async () => {
    const user = userEvent.setup();
    const { onBack, onConfirm } = draw(
      emptyPlan({ refused: [refused(2)], total: 1 }),
      { online: false }
    );
    const button = importButton();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe(OFFLINE_ID);
    await user.click(button);
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("ImportPreviewStep: the notices", () => {
  it("advises smaller files above 200 rows to send, and not at 200", () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => ready(index + 2));
    const { unmount } = render(
      <ImportPreviewStep
        bodyRef={createRef<HTMLDivElement>()}
        limitHelp={null}
        offline={null}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        online
        plan={planOf(rows(200))}
      />
    );
    expect(screen.queryByText(MORE_THAN_200)).toBeNull();
    unmount();
    draw(planOf(rows(201)));
    expect(
      screen.getByText(
        "São mais de 200 produtos. Se puder, divida a planilha em arquivos menores e importe fora do horário de vendas."
      )
    ).toBeTruthy();
  });

  it("says the stock is an opening one only when a row sent has a quantity", () => {
    const { unmount } = render(
      <ImportPreviewStep
        bodyRef={createRef<HTMLDivElement>()}
        limitHelp={null}
        offline={null}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        online
        plan={planOf([ready(2)])}
      />
    );
    expect(screen.queryByText(OPENING_STOCK)).toBeNull();
    unmount();
    draw(planOf([ready(2, { initialStock: { quantity: 3, unitCost: null } })]));
    expect(screen.getByText(OPENING_STOCK)).toBeTruthy();
  });

  it("says how many products enter with no category", () => {
    draw(mixedPlan());
    expect(
      screen.getByText(
        "1 produto entra sem categoria (a categoria do arquivo não existe na loja)."
      )
    ).toBeTruthy();
  });

  it("writes one note for each column that has the same nickname, with no repeated key", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    draw(
      planOf([ready(2)], {
        aliasedHeaders: [
          { column: "quantity", header: "Qtd" },
          { column: "quantity", header: "Qtd" },
        ],
        ignoredHeaders: ["Marca"],
      })
    );
    const notes = screen.getAllByText("Lemos “Qtd” como Quantidade.");
    expect(notes).toHaveLength(2);
    expect(notes.every((note) => note.tagName === "LI")).toBe(true);
    expect(screen.getByText("A coluna “Marca” não é usada.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  it("shows none of the notices in a clean plan", () => {
    draw(planOf([ready(2), ready(3)], { room: 5 }));
    expect(screen.queryByText(MORE_THAN_200)).toBeNull();
    expect(screen.queryByText(OPENING_STOCK)).toBeNull();
    expect(screen.queryByText(NO_CATEGORY_NOTE)).toBeNull();
    expect(screen.queryByText(LEMOS)).toBeNull();
    expect(screen.queryByText(UNUSED)).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(OWNER_SENTENCE)).toBeNull();
    expect(screen.getAllByRole("list")).toHaveLength(1);
    const emptyParagraphs = [...document.querySelectorAll("p")].filter(
      (paragraph) => paragraph.textContent === ""
    );
    expect(emptyParagraphs).toEqual([]);
  });
});

describe("ImportPreviewStep: the room of the plan and the time", () => {
  it("says how many fit, and the owner's sentence comes inside the alert", () => {
    draw(
      emptyPlan({
        overLimit: [ready(5), ready(6)],
        room: 3,
        toSend: [ready(2), ready(3), ready(4)],
        total: 5,
      }),
      { limitHelp: ASK_OWNER }
    );
    const alert = screen.getByRole("status");
    expect(within(alert).getByText(CABEM)).toBeTruthy();
    expect(within(alert).getByText(OWNER_SENTENCE)).toBeTruthy();
  });

  it("shows no alert when the room was not read or nothing is over the limit", () => {
    const { unmount } = render(
      <ImportPreviewStep
        bodyRef={createRef<HTMLDivElement>()}
        limitHelp={ASK_OWNER}
        offline={null}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        online
        plan={emptyPlan({
          overLimit: [ready(5)],
          room: null,
          toSend: [ready(2)],
          total: 2,
        })}
      />
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(OWNER_SENTENCE)).toBeNull();
    unmount();
    draw(planOf([ready(2)], { room: 3 }), { limitHelp: ASK_OWNER });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(OWNER_SENTENCE)).toBeNull();
  });

  it("gives the duration when there are rows to send and not when there are none", () => {
    const { unmount } = render(
      <ImportPreviewStep
        bodyRef={createRef<HTMLDivElement>()}
        limitHelp={null}
        offline={null}
        onBack={vi.fn()}
        onConfirm={vi.fn()}
        online
        plan={planOf([ready(2), ready(3)])}
      />
    );
    expect(screen.getByText(TWO_PRODUCTS_DURATION)).toBeTruthy();
    expect(screen.queryByText(NOTHING_REFUSED)).toBeNull();
    unmount();
    draw(emptyPlan({ refused: [refused(2)], total: 1 }));
    expect(screen.getByText(NOTHING_REFUSED)).toBeTruthy();
    expect(screen.queryByText(DURATION)).toBeNull();
  });
});
