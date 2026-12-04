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
      "Isto apaga 2 alterações deste aparelho, sem enviá-las ao Polaris, e depois encerra a sessão."
    );
    expect(text).toContain(
      "1 delas já foi enviada e pode ter chegado ao Polaris: confira antes se ela apareceu lá."
    );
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
    expect(dialogText()).toContain(
      "2 delas já foram enviadas e podem ter chegado ao Polaris: confira antes se elas apareceram lá."
    );
  });

  it("com uma alteração, tudo concorda no singular", () => {
    const single: BlockedWorkspace = {
      ...workspace("offline", 1),
      pending: 1,
      total: 1,
    };
    render(
      <LogoutDialog
        blocked={[single]}
        onCancel={none}
        onDiscard={none}
        onRetry={none}
      />
    );
    expect(dialogText()).toContain(
      "Este aparelho guarda 1 alteração que o Polaris ainda não recebeu. Se você sair agora sem enviar, ela se perde."
    );
    expect(dialogText()).toContain("Loja Centro: 1 alteração.");
    fireEvent.click(screen.getByRole("button", { name: "Descartar e sair…" }));
    expect(dialogText()).toContain(
      "Isto apaga 1 alteração deste aparelho, sem enviá-la ao Polaris, e depois encerra a sessão. 1 delas já foi enviada"
    );
  });

  it("com mais de uma, o aviso de sair diz elas se perdem", () => {
    render(
      <LogoutDialog
        blocked={[workspace("offline")]}
        onCancel={none}
        onDiscard={none}
        onRetry={none}
      />
    );
    expect(dialogText()).toContain(
      "Este aparelho guarda 2 alterações que o Polaris ainda não recebeu. Se você sair agora sem enviar, elas se perdem."
    );
  });
});
