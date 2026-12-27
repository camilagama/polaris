// @vitest-environment happy-dom
import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listRules: vi.fn(),
  updateRule: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { expense: api },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { ExpenseRulesPanel } from "./expense-rules-panel";

vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 10_000 });

const organizationId = "org_1";
const RENT = "c0000000-0000-4000-8000-000000000001";
const NOTHING_CHANGED = "Nada mudou.";
const UPDATED = "Recorrente atualizada.";

const category: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  groupKey: "operational",
  id: RENT,
  name: "Aluguel e contas",
  organizationId,
  status: "active",
  systemKey: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

const rule = {
  amount: "10.00",
  categoryGroup: "operational",
  categoryId: RENT,
  categoryName: "Aluguel e contas",
  description: "Aluguel",
  endsOn: null,
  frequency: "monthly",
  id: "rule-a",
  nextOccurrenceOn: "2026-12-05",
  payee: null,
  startsOn: "2026-01-05",
  status: "active",
  version: 3,
} as unknown as ExpenseRuleReadModel;

const onChanged = vi.fn();

type User = ReturnType<typeof userEvent.setup>;

async function renderPanel() {
  const user = userEvent.setup();
  render(
    <ExpenseRulesPanel
      categories={[category]}
      enabled
      onChanged={onChanged}
      organizationId={organizationId}
      today="2026-12-01"
    />
  );
  await screen.findByRole("button", {
    name: "Editar despesa recorrente Aluguel",
  });
  return user;
}

async function openEdit(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Editar despesa recorrente Aluguel" })
  );
  await screen.findByRole("dialog");
}

async function save(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Salvar alterações" })
  );
}

/** The first save gets no answer, and the form stays open with the doubt. */
async function saveAndLoseTheAnswer(user: User) {
  api.updateRule.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await openEdit(user);
  await user.type(screen.getByLabelText("Descrição"), " b");
  await save(user);
  await screen.findByText(CHANGE_FAULT_UNKNOWN);
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function saysOnly(said: string, never: string) {
  await dialogGone();
  await screen.findByText(said);
  expect(screen.queryByText(never)).toBeNull();
}

beforeEach(() => {
  api.listRules.mockResolvedValue({ rules: [rule] });
  onChanged.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  api.listRules.mockReset();
  api.updateRule.mockReset();
  onChanged.mockReset();
});

describe("aviso de uma recorrente editada", () => {
  it("sem nada a mudar: diz Nada mudou. e relê a lista", async () => {
    api.updateRule.mockResolvedValue({ changed: false, rule });
    const user = await renderPanel();
    await openEdit(user);

    await save(user);

    await saysOnly(NOTHING_CHANGED, UPDATED);
    expect(api.listRules).toHaveBeenCalledTimes(2);
  });

  it("com mudança: diz Recorrente atualizada.", async () => {
    api.updateRule.mockResolvedValue({ changed: true, rule });
    const user = await renderPanel();
    await openEdit(user);

    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("reenvio depois de envio sem resposta: mantém Recorrente atualizada.", async () => {
    api.updateRule.mockResolvedValue({ changed: false, rule });
    const user = await renderPanel();
    await saveAndLoseTheAnswer(user);

    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("reenvio do digitado que ficou depois de fechar por Esc: mantém a frase", async () => {
    api.updateRule.mockResolvedValue({ changed: false, rule });
    const user = await renderPanel();
    await saveAndLoseTheAnswer(user);
    await user.keyboard("{Escape}");
    await dialogGone();

    await openEdit(user);
    await save(user);

    await saysOnly(UPDATED, NOTHING_CHANGED);
  });

  it("depois de Cancelar, abrir de novo é outra edição: diz Nada mudou.", async () => {
    api.updateRule.mockResolvedValue({ changed: false, rule });
    const user = await renderPanel();
    await saveAndLoseTheAnswer(user);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await dialogGone();

    await openEdit(user);
    await save(user);

    await saysOnly(NOTHING_CHANGED, UPDATED);
  });
});
