import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LogoutDialog } from "./logout-dialog";
import type { BlockedWorkspace } from "./logout-guard";

const ERROR_ALERT = /<div[^>]*role="alert"[^>]*>.*?<\/div>/s;
const none = () => undefined;
const blocked = (
  overrides: Partial<BlockedWorkspace> = {}
): BlockedWorkspace => ({
  attention: { items: [], waitingBehind: 0 },
  label: "Loja Centro",
  pending: 2,
  reason: "offline",
  sending: 0,
  total: 2,
  ...overrides,
});

const refusedWork = () =>
  blocked({
    attention: {
      items: [
        {
          actions: ["discard"],
          blocksQueue: true,
          cause: "sku_conflict",
          code: "sku_conflict",
          commandId: "0199c2d0-0000-7000-8000-000000000101",
          detail: "x",
          kind: "product",
          redone: false,
          title: "Produto",
        },
      ],
      waitingBehind: 0,
    },
    reason: "refused",
  });

function render(
  items: BlockedWorkspace[],
  busy = false,
  errorMessage: string | null = null
): string {
  return renderToStaticMarkup(
    <LogoutDialog
      blocked={items}
      busy={busy}
      errorMessage={errorMessage}
      onCancel={none}
      onDiscard={none}
      onRetry={none}
      onShowAttention={none}
    />
  );
}

describe("the logout dialog", () => {
  it("leaves out Ver Pendências where the person is already on that page", () => {
    const html = renderToStaticMarkup(
      <LogoutDialog
        blocked={[refusedWork()]}
        onCancel={none}
        onDiscard={none}
        onRetry={none}
      />
    );
    expect(html).not.toContain("Ver Pendências");
    expect(html).toContain("Ficar conectado");
    expect(render([refusedWork()])).toContain("Ver Pendências");
  });

  it("says how much work would be lost and why it could not be sent", () => {
    const html = render([blocked()]);
    expect(html).toContain("2 alterações");
    expect(html).toContain("Loja Centro");
    expect(html).toContain("sem conexão com o Polaris");
    expect(html).toContain("elas se perdem");
  });

  it("offers retry, staying signed in and a discard that is not immediate", () => {
    const html = render([blocked()]);
    expect(html).toContain("Tentar enviar novamente");
    expect(html).toContain("Ficar conectado");
    expect(html).toContain("Descartar e sair…");
    expect(html).not.toContain("Confirmar");
    expect(html).not.toContain("Ver Pendências");
  });

  it("offers the attention panel only when the server refused something", () => {
    const html = render([
      blocked({
        attention: {
          items: [
            {
              actions: ["discard"],
              blocksQueue: true,
              cause: "sku_conflict",
              code: "sku_conflict",
              commandId: "0199c2d0-0000-7000-8000-000000000101",
              detail: "x",
              kind: "product",
              redone: false,
              title: "Produto",
            },
          ],
          waitingBehind: 0,
        },
        reason: "refused",
      }),
    ]);
    expect(html).toContain("O Polaris recusou alterações");
    expect(html).toContain("Ver Pendências");
  });

  it("adds up several workspaces and has no way to log out anyway", () => {
    const html = render([
      blocked(),
      blocked({ label: "Loja Norte", reason: "still_pending", total: 3 }),
    ]);
    expect(html).toContain("5 alterações");
    expect(html).toContain("Loja Norte");
    const lower = html.toLowerCase();
    expect(lower).not.toContain("sair assim mesmo");
    expect(lower).not.toContain("forç");
  });

  it("disables the buttons while working", () => {
    const html = render([blocked()], true);
    expect(html.match(/<button\b/g)).toHaveLength(3);
    expect(html.match(/<button\b[^>]*\sdisabled=""/g)).toHaveLength(3);
  });

  it("says why the retry failed as an error alert with the circle", () => {
    const html = render([blocked()], false, "Não deu para enviar agora.");
    const alert = html.match(ERROR_ALERT)?.[0];
    expect(alert).toContain("Não deu para enviar agora.");
    expect(alert).toContain("lucide-circle-alert");
    expect(render([blocked()])).not.toContain('role="alert"');
  });
});
