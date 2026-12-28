// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ExpenseBarFilters, ExpenseFiltersBar } from "./expense-filters";

// sem animação: a pílula tirada sai do DOM na hora
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

const MARKETING: ExpenseCategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  groupKey: "commercial",
  id: "c1",
  name: "Marketing",
  organizationId: "org",
  status: "active",
  systemKey: null,
  updatedAt: "2026-10-01T12:00:00.000Z",
  version: 1,
};
const CATEGORIES = [MARKETING];
const PILL = "Categoria: Marketing, editar";

function Page() {
  const [filters, setFilters] = useState<ExpenseBarFilters>({
    categoryId: "",
    status: "active",
  });
  return (
    <ExpenseFiltersBar
      categories={CATEGORIES}
      filters={filters}
      leading={null}
      onChange={setFilters}
    />
  );
}

const tab = (name: string) => screen.getByRole("tab", { name });
const selected = (name: string) => tab(name).getAttribute("aria-selected");
const pill = () => screen.queryByRole("button", { name: PILL });

async function chooseMarketing(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Filtrar" }));
  await user.click(await screen.findByRole("menuitem", { name: "Categoria" }));
  await user.click(await screen.findByRole("button", { name: "Marketing" }));
}

afterEach(cleanup);

describe("a categoria e a situação de Despesas, uma sem mexer na outra", () => {
  it("em Anuladas, escolher a categoria mostra a pílula e a situação segue em Anuladas", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(tab("Anuladas"));

    await chooseMarketing(user);

    expect(pill()).not.toBeNull();
    expect(selected("Anuladas")).toBe("true");
  });

  it("trocar a situação mantém a categoria escolhida", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await chooseMarketing(user);

    await user.click(tab("Anuladas"));

    expect(selected("Anuladas")).toBe("true");
    expect(pill()).not.toBeNull();
  });

  it("o X da pílula tira a categoria e deixa a situação", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(tab("Anuladas"));
    await chooseMarketing(user);

    await user.click(
      screen.getByRole("button", { name: "Tirar o filtro Categoria" })
    );

    expect(pill()).toBeNull();
    expect(selected("Anuladas")).toBe("true");
  });
});
