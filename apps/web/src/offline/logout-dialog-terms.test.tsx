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
  sending = 0,
  total = 2
): BlockedWorkspace => ({
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: total,
  reason,
  sending,
  total,
});

function openDiscard(sending: number, total: number): string {
  render(
    <LogoutDialog
      blocked={[workspace("offline", sending, total)]}
      onCancel={none}
      onDiscard={none}
      onRetry={none}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Descartar e sair…" }));
  return dialogText();
}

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

  it("nenhuma enviada: apaga sem enviar ao Polaris e não fala de envio", () => {
    const text = openDiscard(0, 2);
    expect(text).toContain(
      "Isto apaga 2 alterações deste aparelho, sem enviá-las ao Polaris, e depois encerra a sessão."
    );
    expect(text).not.toContain("já foi");
    expect(text).not.toContain("já foram");
    expect(text).not.toMatch(OLD_OPERATIONS);
    expect(text).not.toMatch(OLD_SERVER);
  });

  it("nenhuma enviada e uma só alteração: enviá-la no singular", () => {
    expect(openDiscard(0, 1)).toContain(
      "Isto apaga 1 alteração deste aparelho, sem enviá-la ao Polaris, e depois encerra a sessão."
    );
  });

  it("uma de uma enviada: a frase de apagar não nega o envio", () => {
    const text = openDiscard(1, 1);
    expect(text).toContain(
      "Isto apaga 1 alteração deste aparelho e depois encerra a sessão. Ela já foi enviada e pode ter chegado ao Polaris: confira antes se apareceu lá."
    );
    expect(text).not.toContain("sem enviá");
    expect(text).not.toContain("1 delas");
  });

  it("duas de duas enviadas: todas no plural, sem negar o envio", () => {
    const text = openDiscard(2, 2);
    expect(text).toContain(
      "Isto apaga 2 alterações deste aparelho e depois encerra a sessão. Elas já foram enviadas e podem ter chegado ao Polaris: confira antes se apareceram lá."
    );
    expect(text).not.toContain("sem enviá");
    expect(text).not.toContain("2 delas");
  });

  it("uma de três enviada: diz quantas das alterações já foram", () => {
    const text = openDiscard(1, 3);
    expect(text).toContain(
      "Isto apaga 3 alterações deste aparelho e depois encerra a sessão. 1 delas já foi enviada e pode ter chegado ao Polaris: confira antes se ela apareceu lá."
    );
    expect(text).not.toContain("sem enviá");
  });

  it("duas de três enviadas: parte enviada no plural", () => {
    expect(openDiscard(2, 3)).toContain(
      "Isto apaga 3 alterações deste aparelho e depois encerra a sessão. 2 delas já foram enviadas e podem ter chegado ao Polaris: confira antes se elas apareceram lá."
    );
  });

  it("com uma alteração, tudo concorda no singular", () => {
    const single = workspace("offline", 0, 1);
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
