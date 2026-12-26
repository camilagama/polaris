// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttentionItem } from "./attention";

const hiding = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiding.hidden, () => undefined],
}));

const { AttentionPanel } = await import("./attention-panel");

const AMOUNT = /R\$\s?\d/;
const CONFIRM_GROUP = /^Confirmar descarte de /;

const sale: AttentionItem = {
  actions: ["redo_sale", "discard"],
  blocksQueue: true,
  cause: "authorization_revoked",
  code: "authorization_revoked",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "Seu acesso mudou antes do envio.",
  kind: "sale",
  redone: false,
  title: "Venda de R$ 89,90 · 01/11, 14:20",
};

async function openConfirmation() {
  const onDiscard = vi.fn();
  render(
    <AttentionPanel
      onDiscard={onDiscard}
      onResubmit={vi.fn()}
      onSignInAgain={vi.fn()}
      summary={{ items: [sale], waitingBehind: 0 }}
    />
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Descartar…" }));
  const group = screen.getByRole("group", { name: CONFIRM_GROUP });
  return { group, onDiscard, user };
}

beforeEach(() => {
  hiding.hidden = false;
});

afterEach(cleanup);

describe("a confirmação de descarte em Pendências", () => {
  it("diz o que será perdido antes de confirmar", async () => {
    const { group } = await openConfirmation();

    expect(group.textContent).toContain(
      "A venda será apagada deste aparelho e não será registrada."
    );
    expect(group.textContent).toContain("use Refazer esta venda antes");
  });

  it("Manter registro fecha a confirmação, não descarta e devolve o foco a Descartar", async () => {
    const { onDiscard, user } = await openConfirmation();

    await user.click(screen.getByRole("button", { name: "Manter registro" }));

    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
    expect(onDiscard).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Descartar…")
    );
  });

  it("com os valores escondidos, o nome da confirmação não traz o valor da venda", async () => {
    hiding.hidden = true;

    const { group } = await openConfirmation();

    const name = group.getAttribute("aria-label") ?? "";
    expect(name).not.toMatch(AMOUNT);
    expect(name).toContain("valor escondido");
    expect(name).toContain("01/11, 14:20");
  });
});
