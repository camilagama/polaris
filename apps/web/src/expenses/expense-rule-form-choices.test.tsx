// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import { ExpenseRuleForm } from "./expense-rule-form";

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;
const TODAY = "2026-12-10";

function makeCategory(
  id: string,
  name: string,
  status: "active" | "archived" = "active"
): ExpenseCategoryReadModel {
  return {
    archivedAt: status === "archived" ? "2026-11-01T00:00:00.000Z" : null,
    groupKey: "operational",
    id,
    name,
    status,
    systemKey: null,
  } as ExpenseCategoryReadModel;
}

const FRETE_ID = "f0000000-0000-4000-8000-000000000011";
const ALUGUEL_ID = "f0000000-0000-4000-8000-000000000012";
const SOFTWARE_ID = "f0000000-0000-4000-8000-000000000013";
const OLD_ID = "f0000000-0000-4000-8000-000000000014";

const CATEGORIES = [
  makeCategory(FRETE_ID, "Frete"),
  makeCategory(ALUGUEL_ID, "Aluguel"),
  makeCategory(SOFTWARE_ID, "Software", "archived"),
  makeCategory(OLD_ID, "Embalagem", "archived"),
];

const RULE = {
  amount: "120.00",
  categoryGroup: "operational",
  categoryId: SOFTWARE_ID,
  categoryName: "Software",
  description: "Sistema",
  endsOn: null,
  frequency: "monthly",
  id: "rule-1",
  nextOccurrenceOn: "2026-12-15",
  payee: null,
  startsOn: "2026-12-05",
  status: "active",
  version: 1,
} as unknown as ExpenseRuleReadModel;

const noop = () => undefined;
const saved = () => Promise.resolve(true);

afterEach(cleanup);

function renderForm(editing: ExpenseRuleReadModel | null) {
  return render(
    <Dialog open>
      <ExpenseRuleForm
        categories={CATEGORIES}
        disabled={false}
        editing={editing}
        feedback={null}
        onCancel={noop}
        onDraftChange={noop}
        onSave={saved}
        saving={false}
        today={TODAY}
      />
    </Dialog>
  );
}

async function optionNames(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("combobox", { name: "Categoria" }));
  const options = await screen.findAllByRole("option", {}, SLOW_FIND);
  return options.map((option) => option.textContent);
}

async function openEndsOn(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole("button", { name: "Termina em, Escolher data" })
  );
}

function dayButton(iso: string): Element | null {
  return document.querySelector(`[data-day="${iso}"] button`);
}

describe("ExpenseRuleForm, as categorias que o lojista pode escolher", () => {
  it("uma recorrente nova oferece só as categorias ativas", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderForm(null);
    expect(await optionNames(user)).toEqual(["Frete", "Aluguel"]);
  });

  it("ao editar, a categoria da regra continua na lista mesmo arquivada, com o aviso, e as outras arquivadas não", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderForm(RULE);
    expect(await optionNames(user)).toEqual([
      "Frete",
      "Aluguel",
      "Software (arquivada)",
    ]);
  });
});

describe("ExpenseRuleForm, o fim da repetição", () => {
  it("'Termina em' não deixa escolher um dia antes do começo", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderForm(null);
    await openEndsOn(user);
    await waitFor(
      () => expect(dayButton("2026-12-09")).not.toBeNull(),
      SLOW_FIND
    );
    expect(dayButton("2026-12-09")?.getAttribute("aria-disabled")).toBe("true");
    expect(dayButton("2026-12-10")?.getAttribute("aria-disabled")).toBeNull();
  });

  it("ao editar, o limite é o começo da regra, não o dia de hoje", {
    timeout: LONG_JOURNEY,
  }, async () => {
    const user = userEvent.setup();
    renderForm(RULE);
    await openEndsOn(user);
    await waitFor(
      () => expect(dayButton("2026-12-04")).not.toBeNull(),
      SLOW_FIND
    );
    expect(dayButton("2026-12-04")?.getAttribute("aria-disabled")).toBe("true");
    expect(dayButton("2026-12-05")?.getAttribute("aria-disabled")).toBeNull();
  });
});
