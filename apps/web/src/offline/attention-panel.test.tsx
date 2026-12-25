import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import type { AttentionItem, AttentionSummary } from "./attention";

const hiding = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiding.hidden, () => undefined],
}));

const {
  AttentionPanel,
  AttentionUnavailable,
  OFFLINE_BROWSER_REASON,
  OFFLINE_NEUTRAL_REASON,
  OFFLINE_PLAN_REASON,
  OFFLINE_UNAVAILABLE_TITLE,
  refusedText,
  signInAgainButtonId,
} = await import("./attention-panel");
type AttentionPanelProps = import("./attention-panel").AttentionPanelProps;

import { RECOGNIZING_UNAVAILABLE_TEXT } from "./runtime/devices-model";
import {
  PLAN_REFUSED_REASON,
  SERVER_START_FAILED_REASON,
} from "./runtime/offline-runtime";

const AMOUNT = /R\$\s?\d/;
const HOME_LINK = /<a [^>]*aria-label="Voltar para o Início"[^>]*href="\/"/;
const SIGN_IN_AGAIN_OFF = /disabled=""[^>]*>Sair e entrar de novo/;
const none = () => undefined;
const item = (overrides: Partial<AttentionItem> = {}): AttentionItem => ({
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
  ...overrides,
});

function render(
  summary: AttentionSummary,
  extra: Partial<AttentionPanelProps> = {}
): string {
  return renderToStaticMarkup(
    <AttentionPanel
      onDiscard={none}
      onResubmit={none}
      onSignInAgain={none}
      summary={summary}
      {...extra}
    />
  );
}

describe("the attention panel", () => {
  it("is the page of the screen: one h1 with the title, with or without items", () => {
    for (const summary of [
      { items: [], waitingBehind: 0 },
      { items: [item()], waitingBehind: 0 },
    ]) {
      const html = render(summary);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).toContain("Pendências</h1>");
    }
  });

  it("says what the page holds in the (i) beside the title, with or without items, and has no subtitle line", () => {
    for (const summary of [
      { items: [], waitingBehind: 0 },
      { items: [item()], waitingBehind: 0 },
    ]) {
      const html = render(summary);
      expect(html).toContain('aria-label="Sobre Pendências"');
      expect(html).not.toContain("attention-subtitle");
      expect(html).not.toContain("Polaris recusou");
      expect(html.indexOf("Pendências</h1>")).toBeLessThan(
        html.indexOf('aria-label="Sobre Pendências"')
      );
      expect(html.toLowerCase()).not.toContain("o que mudou");
    }
  });

  it("tells the cause of the account apart from the cause of the data without relying on color: an icon and the text", () => {
    const html = render({
      items: [
        item({ cause: "entitlement_changed", code: "entitlement_changed" }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain("lucide-circle-alert");
    expect(html).toContain('aria-hidden="true"');
    expect(render({ items: [item()], waitingBehind: 0 })).toContain(
      "lucide-triangle-alert"
    );
  });

  it("says so when nothing needs attention", () => {
    const html = render({ items: [], waitingBehind: 0 });
    expect(html).toContain("Nenhuma pendência de envio");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('data-slot="help-tip"');
  });

  it("says the count in the strip, in the singular and without the queue", () => {
    expect(refusedText({ items: [item()], waitingBehind: 0 })).toBe(
      "1 registro recusado"
    );
    expect(refusedText({ items: [item()], waitingBehind: 1 })).toBe(
      "1 registro recusado · 1 na fila atrás dele"
    );
    expect(
      refusedText({
        items: [
          item(),
          item({ commandId: "0199c2d0-0000-7000-8000-000000000103" }),
        ],
        waitingBehind: 1,
      })
    ).toBe("2 registros recusados · 1 na fila atrás deles");
  });

  it("has no strip when nothing needs attention", () => {
    expect(render({ items: [], waitingBehind: 0 })).not.toContain(
      "Precisa de ação"
    );
  });

  it("shows each refused operation with its cause, code and only its own actions", () => {
    const html = render({
      items: [
        item(),
        item({
          actions: ["discard"],
          blocksQueue: false,
          cause: "sku_conflict",
          code: "sku_conflict",
          commandId: "0199c2d0-0000-7000-8000-000000000102",
          detail: "Outro produto já usa este SKU.",
          kind: "product",
          title: "Produto Camiseta",
        }),
      ],
      waitingBehind: 3,
    });
    expect(html).toContain("Venda de 2 itens");
    expect(html).toContain("Produto Camiseta");
    expect(html).toContain("Código: sku_conflict");
    expect(html).toContain('aria-label="Detalhes de Produto Camiseta"');
    expect(html).toContain("Trava a fila. O resto espera por ele.");
    expect(html).toContain("Precisa de ação");
    expect(html).toContain("2 registros recusados · 3 na fila atrás deles");
    expect(html).not.toContain("O Polaris recusou");
    expect(html.match(/Reenviar venda/g)).toHaveLength(1);
    expect(html.match(/Descartar…/g)).toHaveLength(2);
  });

  it("offers Refazer esta venda in the primary action, then the discard, for a sale refused by authorization", () => {
    const html = render({
      items: [
        item({
          actions: ["redo_sale", "sign_in_again", "discard"],
          cause: "authorization_revoked",
          code: "authorization_revoked",
        }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain("Refazer esta venda");
    expect(html.indexOf("Refazer esta venda")).toBeLessThan(
      html.indexOf("Descartar…")
    );
  });

  it("says Descartar a venda recusada, and no redo, once the sale was redone", () => {
    const html = render({
      items: [
        item({
          actions: ["discard"],
          cause: "authorization_revoked",
          code: "authorization_revoked",
          redone: true,
        }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain("Descartar a venda recusada…");
    expect(html).not.toContain("Refazer esta venda");
  });

  it("says what stopped the redo, line by line, in an alert of the card of that sale only", () => {
    const refused = item({
      actions: ["redo_sale", "discard"],
      cause: "authorization_revoked",
      code: "authorization_revoked",
    });
    const other = item({
      actions: ["discard"],
      commandId: "0199c2d0-0000-7000-8000-000000000199",
    });
    const html = render(
      { items: [refused, other], waitingBehind: 0 },
      {
        redoProblem: {
          commandId: refused.commandId,
          lines: [
            { available: 1, kind: "short", label: "Caneca", requested: 3 },
          ],
          message: "A venda não foi preenchida.",
        },
      }
    );
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    expect(html.indexOf('role="alert"')).toBeGreaterThan(
      html.indexOf("Refazer esta venda")
    );
    expect(html).toContain("A venda não foi preenchida.");
    expect(html).toContain("Caneca: a venda tinha 3 unidades e o saldo é 1.");
  });

  it("takes a plan refusal to Assinatura with a real link, not to a button that does nothing", () => {
    const html = render({
      items: [
        item({
          actions: ["open_subscription", "retry"],
          cause: "entitlement_changed",
          code: "entitlement_changed",
        }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain('href="/configuracoes?aba=assinatura"');
    expect(html).toContain("Ver Assinatura");
    expect(html).not.toContain("Revisar acesso e plano");
    expect(html).not.toContain("Descartar");
  });

  it("shows only Tentar novamente for a plan refusal when Assinatura is unavailable", () => {
    const html = render({
      items: [
        item({
          actions: ["retry"],
          cause: "entitlement_changed",
          code: "entitlement_changed",
          detail: `O plano desta loja não permite mais este registro; nada foi perdido. Regularize o plano com o suporte (${SUPPORT_EMAIL}) e toque em Tentar novamente.`,
        }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain("Tentar novamente");
    expect(html).toContain("Regularize o plano com o suporte");
    expect(html).not.toContain("Ver Assinatura");
    expect(html).not.toContain("aba=assinatura");
    expect(html).not.toContain("Descartar");
  });

  it("offers signing in again, not a retry, for a refusal about the session or the access", () => {
    const html = render({
      items: [
        item({
          actions: ["sign_in_again", "discard"],
          cause: "authorization_revoked",
          code: "authorization_revoked",
        }),
      ],
      waitingBehind: 0,
    });
    expect(html).toContain("Sair e entrar de novo");
    expect(html).not.toContain("Tentar novamente");
    expect(html).not.toContain("Reenviar");
  });

  it("turns signing in again off while the sign-out runs", () => {
    const html = render(
      {
        items: [item({ actions: ["sign_in_again", "discard"] })],
        waitingBehind: 0,
      },
      { signingOut: true }
    );
    expect(html.match(/ disabled=""/g)).toHaveLength(1);
    expect(html).toMatch(SIGN_IN_AGAIN_OFF);
  });

  it("has no control that forces the synchronization", () => {
    const html = render({
      items: [item(), item({ cause: "version_conflict", kind: "stock" })],
      waitingBehind: 1,
    }).toLowerCase();
    expect(html).not.toContain("forç");
    expect(html).not.toContain("forcar");
    expect(html).not.toContain("sincronizar mesmo assim");
  });

  it("disables the buttons of the item being resolved and shows its failure inside its card", () => {
    const first = "0199c2d0-0000-7000-8000-000000000101";
    const second = "0199c2d0-0000-7000-8000-000000000102";
    const html = render(
      {
        items: [
          item({ commandId: first }),
          item({ commandId: second, title: "Venda de R$ 5,00 · 01/11, 10:00" }),
        ],
        waitingBehind: 0,
      },
      {
        busyCommandIds: new Set([first]),
        error: { commandId: first, message: "Não foi possível descartar." },
      }
    );
    const cards = html.split("<li ").slice(1);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain("Não foi possível descartar.");
    expect(cards[1]).not.toContain("Não foi possível descartar.");
    expect(html.indexOf("Não foi possível descartar.")).toBeGreaterThan(
      html.indexOf("Código: insufficient_stock")
    );
    expect(html.indexOf("Não foi possível descartar.")).toBeGreaterThan(
      html.indexOf("Reenviar venda")
    );
    expect(html.indexOf("Não foi possível descartar.")).toBeGreaterThan(
      html.indexOf("Descartar…")
    );
    expect(html.match(/ disabled=""/g)).toHaveLength(2);
  });

  it("keeps what the sign-out says under the list, and under the empty card too", () => {
    const notices = <p>Os dados deste aparelho foram apagados.</p>;
    expect(
      render({ items: [item()], waitingBehind: 0 }, { notices })
    ).toContain("Os dados deste aparelho foram apagados.");
    expect(render({ items: [], waitingBehind: 0 }, { notices })).toContain(
      "Os dados deste aparelho foram apagados."
    );
  });

  it("gives the sign-in button an id of its card, where the focus returns when the person stays", () => {
    const html = render({
      items: [item({ actions: ["sign_in_again", "discard"] })],
      waitingBehind: 0,
    });
    expect(html).toContain(
      `id="${signInAgainButtonId("0199c2d0-0000-7000-8000-000000000101")}"`
    );
  });

  it("says the list is empty in terms of sending, so it does not contradict the stock warnings", () => {
    const html = render({ items: [], waitingBehind: 0 });
    expect(html).toContain("Nenhuma pendência de envio.");
    expect(html).not.toContain("Nada precisa de atenção");
  });
});

describe("Pendências without the offline mode", () => {
  const html = (reason: string | null) =>
    renderToStaticMarkup(<AttentionUnavailable reason={reason} />);

  it("has the title, one warning and one link back to the Início, and no subtitle", () => {
    for (const reason of [PLAN_REFUSED_REASON, null]) {
      const out = html(reason);
      expect(out.match(/<h1[ >]/g)).toHaveLength(1);
      expect(out).toContain("Pendências</h1>");
      expect(out).not.toContain("attention-subtitle");
      expect(out).toContain('role="status"');
      expect(out).toContain(OFFLINE_UNAVAILABLE_TITLE);
      expect(out.match(/<a /g)).toHaveLength(1);
      expect(out).toMatch(HOME_LINK);
    }
  });

  it("says the plan when the plan refused it, and never the browser's sentence", () => {
    const out = html(PLAN_REFUSED_REASON);
    expect(out).toContain(OFFLINE_PLAN_REASON);
    expect(out).not.toContain(OFFLINE_BROWSER_REASON);
  });

  it.each([
    ["no reason is known", null],
    ["the local queue does not open", "queue_open_failed"],
    ["the last sync failed", "sync_failed"],
  ])(
    "says the browser's sentence, never the plan's, when %s",
    (_name, reason) => {
      const out = html(reason);
      expect(out).toContain(OFFLINE_BROWSER_REASON);
      expect(out).not.toContain(OFFLINE_PLAN_REASON);
      expect(out).not.toContain(OFFLINE_NEUTRAL_REASON);
    }
  );

  it.each([
    "legal_acceptance_required",
    "organization_closed",
    "purge_failed",
    "session_changed",
    "session_refused",
  ])(
    "does not blame the browser when the reason is about the account (%s)",
    (reason) => {
      const out = html(reason);
      expect(out).toContain(OFFLINE_NEUTRAL_REASON);
      expect(out).not.toContain(OFFLINE_BROWSER_REASON);
      expect(out).not.toContain(OFFLINE_PLAN_REASON);
    }
  );

  it("does not blame the browser when the server failed at the start", () => {
    const out = html(SERVER_START_FAILED_REASON);
    expect(out).toContain(OFFLINE_NEUTRAL_REASON);
    expect(out).not.toContain(OFFLINE_BROWSER_REASON);
    expect(out).not.toContain(OFFLINE_PLAN_REASON);
  });

  it("uses the words of Aparelhos for the browser", () => {
    expect(
      RECOGNIZING_UNAVAILABLE_TEXT.startsWith(
        OFFLINE_BROWSER_REASON.slice(0, -1)
      )
    ).toBe(true);
  });
});

describe("the attention panel, with Esconder valores", () => {
  const sale = item({
    actions: ["redo_sale", "discard"],
    title: "Venda de R$ 89,90 · 01/11, 14:20",
  });
  const redo = {
    redoProblem: {
      commandId: sale.commandId,
      lines: [
        {
          kind: "unavailable" as const,
          label: "Item 1 (2 unidades a R$ 20,00)",
        },
      ],
      message: "A venda não foi preenchida.",
    },
  };

  beforeEach(() => {
    hiding.hidden = false;
  });

  it("writes the value of the sale and of its lines as they are while the values show", () => {
    const html = render({ items: [sale], waitingBehind: 0 }, redo);
    expect(html).toContain("R$ 89,90");
    expect(html).toContain("R$ 20,00");
  });

  it("masks the value of the sale and of each line of the redo, and keeps the moment", () => {
    hiding.hidden = true;
    const html = render({ items: [sale], waitingBehind: 0 }, redo);
    expect(html).not.toMatch(AMOUNT);
    expect(html).toContain("· 01/11, 14:20");
    expect(html).toContain("unidades a ");
    expect(html).toContain("valor escondido");
  });
});
