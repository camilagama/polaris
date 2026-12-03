// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LogoutDialog } from "./logout-dialog";
import type { BlockedWorkspace, LogoutBlockReason } from "./logout-guard";

const OLD_OPERATIONS = /operaç/i;
const OLD_SERVER = /servidor/i;
const none = () => undefined;
const REASONS: LogoutBlockReason[] = ["offline", "refused", "still_pending"];

const workspace = (
  reason: LogoutBlockReason,
  sending = 0
): BlockedWorkspace => ({
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason,
  sending,
  total: 2,
});

function dialogText(): string {
  return screen.getByRole("alertdialog").textContent ?? "";
}

afterEach(cleanup);

describe("os termos do diálogo de Sair", () => {
  it.each(REASONS)(
    "diz alterações e Polaris, nunca operações nem servidor (%s)",
    (reason) => {
      render(
        <LogoutDialog
          blocked={[workspace(reason)]}
          onCancel={none}
          onDiscard={none}
          onRetry={none}
        />
      );
      const text = dialogText();
      expect(text).toContain("guarda 2 alterações que o Polaris ainda não");
      expect(text).toContain("Loja Centro: 2 alterações.");
      expect(text).not.toMatch(OLD_OPERATIONS);
      expect(text).not.toMatch(OLD_SERVER);
    }
  );

  it("na etapa de descartar, o aviso fala do Polaris e das alterações", () => {
    render(
      <LogoutDialog
        blocked={[workspace("offline", 1)]}
        onCancel={none}
        onDiscard={none}
        onRetry={none}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Descartar e sair…" }));
    const text = dialogText();
    expect(text).toContain(
      "Isto apaga 2 alterações deste aparelho, sem registrá-las no Polaris"
    );
    expect(text).toContain("o Polaris pode ter recebido");
    expect(text).toContain("1 delas já foi enviada");
    expect(text).not.toMatch(OLD_OPERATIONS);
    expect(text).not.toMatch(OLD_SERVER);
  });

  it("com mais de uma já enviada, o aviso concorda no plural", () => {
    render(
      <LogoutDialog
        blocked={[workspace("offline", 2)]}
        onCancel={none}
        onDiscard={none}
        onRetry={none}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Descartar e sair…" }));
    expect(dialogText()).toContain("2 delas já foram enviadas");
  });
});
