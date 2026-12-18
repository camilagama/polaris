// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerList } from "./customer-list";

const noop = () => undefined;

const customer: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000061",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const ANONYMIZE_PHRASE =
  "Anonimizar remove o nome, o telefone, o e-mail e as observações deste cliente. Não dá para desfazer. As vendas ligadas a ele continuam com os mesmos valores.";

afterEach(cleanup);

async function openAnonymizeConfirm() {
  render(
    <CustomerList
      count="1 cliente"
      customers={[customer]}
      isLoading={false}
      isOffline={false}
      onAnonymize={noop}
      onArchive={noop}
      onEdit={noop}
      onRestore={noop}
      pendingAction={null}
      query=""
      status="active"
      syncStates={new Map()}
      today="2026-11-21"
      total={1}
      updateStates={new Map()}
    />
  );
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Ana Lima" })
  );
  await user.click(
    await screen.findByRole("menuitem", { name: "Anonimizar…" })
  );
  return screen.findByRole("group", {
    name: "Confirmar a anonimização de Ana Lima",
  });
}

describe("a confirmação de anonimizar um cliente, palavra e-mail", () => {
  it("fica inteira num elemento whitespace-nowrap, sem mudar o texto da frase", async () => {
    const block = await openAnonymizeConfirm();
    const phrase = block.querySelector("p");
    expect(phrase?.textContent).toBe(ANONYMIZE_PHRASE);
    const nowrap = [...block.querySelectorAll("p *")].filter((node) =>
      node.classList.contains("whitespace-nowrap")
    );
    expect(nowrap.map((node) => node.textContent)).toEqual(["e-mail"]);
  });
});
