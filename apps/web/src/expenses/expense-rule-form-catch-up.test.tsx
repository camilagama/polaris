// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/ui/dialog";
import { ExpenseRuleForm } from "./expense-rule-form";
import type { RuleDraft } from "./expense-rule-model";

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.setConfig({ testTimeout: 20_000 });

const SLOW_FIND = { timeout: 10_000 };
const TODAY = "2027-01-01";
const PLAIN_HINT =
  "Se a data já passou, as ocorrências atrasadas são lançadas de uma vez.";
const STARTS_BUTTON = /^Começa em,/;

const CATEGORIES: ExpenseCategoryReadModel[] = [];
const noop = () => undefined;
const saved = () => Promise.resolve(true);

afterEach(cleanup);

function renderForm(overrides: Partial<RuleDraft> = {}) {
  render(
    <Dialog open>
      <ExpenseRuleForm
        categories={CATEGORIES}
        disabled={false}
        editing={null}
        feedback={null}
        keptDraft={{
          amount: "",
          categoryId: "",
          description: "",
          endsOn: "",
          frequency: "monthly",
          payee: "",
          startsOn: "2026-01-05",
          ...overrides,
        }}
        onCancel={noop}
        onDraftChange={noop}
        onSave={saved}
        saving={false}
        today={TODAY}
      />
    </Dialog>
  );
}

/** What is read with the "Começa em" button. */
function startHelp(): string {
  const id = screen
    .getByRole("button", { name: STARTS_BUTTON })
    .getAttribute("aria-describedby");
  return (id ?? "")
    .split(" ")
    .map((part) => document.getElementById(part)?.textContent ?? "")
    .join("");
}

const dayButton = (iso: string) =>
  document.querySelector(`[data-day="${iso}"] button`);

describe("a ajuda de 'Começa em' numa despesa recorrente nova", () => {
  it("diz quantas despesas saem de uma vez, da primeira à última", () => {
    renderForm();

    expect(startHelp()).toBe(
      "Ao salvar, 12 despesas serão lançadas de uma vez, de 05/01/2026 a 05/12/2026."
    );
    expect(screen.queryByText(PLAIN_HINT)).toBeNull();
  });

  it.each([
    ["início hoje", { startsOn: TODAY }],
    ["início futuro", { startsOn: "2027-03-01" }],
    ["data inválida", { startsOn: "2026-02-30" }],
    ["uma só atrasada", { startsOn: "2026-12-05" }],
  ])("fica como antes com %s", (_name, overrides) => {
    renderForm(overrides);

    expect(startHelp()).toBe(PLAIN_HINT);
  });

  it("acompanha o início escolhido", async () => {
    renderForm({ startsOn: "2026-12-05" });
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: STARTS_BUTTON }));
    await waitFor(() => {
      expect(dayButton("2026-12-05")).not.toBeNull();
    }, SLOW_FIND);
    await user.click(screen.getByRole("button", { name: "Mês anterior" }));
    await waitFor(() => {
      expect(dayButton("2026-11-05")).not.toBeNull();
    }, SLOW_FIND);
    await user.click(dayButton("2026-11-05") as HTMLElement);

    await waitFor(() => {
      expect(startHelp()).toBe(
        "Ao salvar, 2 despesas serão lançadas de uma vez, de 05/11/2026 a 05/12/2026."
      );
    });
  });

  it("acompanha a frequência escolhida", async () => {
    renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole("combobox", { name: "Frequência" }));
    await user.click(
      await screen.findByRole("option", { name: "Toda semana" }, SLOW_FIND)
    );

    await waitFor(() => {
      expect(startHelp()).toBe(
        "Ao salvar, 52 despesas serão lançadas de uma vez, de 05/01/2026 a 28/12/2026."
      );
    });
  });

  it("acompanha o término, também quando é limpo", async () => {
    renderForm({ endsOn: "2026-03-20" });
    expect(startHelp()).toBe(
      "Ao salvar, 3 despesas serão lançadas de uma vez, de 05/01/2026 a 05/03/2026."
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Limpar data de término" }));

    await waitFor(() => {
      expect(startHelp()).toContain("Ao salvar, 12 despesas");
    });
  });
});
