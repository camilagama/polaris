import type { Api } from "../api";
import { PROBLEM_TEXT, type Problem } from "../api";
import { facts, table } from "../blocks";
import { type Dom, storeName } from "../dom";
import {
  attentionText,
  billingStateText,
  brasiliaDay,
  brasiliaMoment,
  cycleText,
  entitlementText,
  grantValueText,
  paymentText,
  planText,
  quotaStatusText,
  quotaText,
  revokedText,
  storeStatusText,
} from "../format";
import { createNotice } from "../notice";
import type { OrganizationDiagnostics } from "../types";

export interface DiagnosticsView {
  element: HTMLElement;
  /** Reads one store's diagnostics and shows them; a later choice wins over an answer still on its way. */
  show: (organization: { id: string; name: string }) => Promise<void>;
}

const NO_VALUE = "—";
/** Reading again fixes a read that failed on the way; it does not fix a store that is not there or a refusal. */
const NOT_FIXED_BY_READING: ReadonlySet<Problem> = new Set([
  "forbidden",
  "not_found",
  "session",
]);
/** The one situation that stays quiet on a phone (`quota-ok`); any other, an unknown one too, is one to read. */
const OK_STATUS = "ok";

/** A fact the server has no value for is left out: a dash says nothing, and a row of dashes is noise. */
function withValue(pairs: readonly (readonly [string, string])[]) {
  return pairs.filter(([, value]) => value !== NO_VALUE);
}

function storeFacts(dom: Dom, report: OrganizationDiagnostics) {
  return facts(dom, [
    ["Situação", storeStatusText(report.organization.status)],
    ["Criada em", brasiliaDay(report.organization.createdAt)],
    ["Pessoas com acesso", String(report.organization.members)],
    ["Aparelhos com venda offline", String(report.offline.devices)],
    [
      "Última sincronização",
      report.sync.lastReceivedAt === null
        ? "nunca"
        : brasiliaDay(report.sync.lastReceivedAt),
    ],
  ]);
}

function renewalText(billing: OrganizationDiagnostics["billing"]): string {
  if (billing === null) {
    return "—";
  }
  return billing.cancelAtPeriodEnd
    ? "Cancelamento pedido: acaba no fim do período"
    : "Sem cancelamento pedido";
}

function planFacts(dom: Dom, report: OrganizationDiagnostics) {
  const { billing, entitlements } = report;
  const shown = facts(
    dom,
    withValue([
      ["Plano em vigor", planText(entitlements.plan)],
      ["Assinatura", billingStateText(billing?.state ?? null)],
      ["Fim do acesso", brasiliaDay(entitlements.accessEndsAt)],
      ["Ciclo", cycleText(billing?.cycleMonths ?? null)],
      ["Forma de pagamento", paymentText(billing?.provider ?? null)],
      ["Renovação", renewalText(billing)],
      ["Teste do Pro começou em", brasiliaDay(billing?.trialStartedAt ?? null)],
      ["Último fato de cobrança", brasiliaDay(billing?.lastFactAt ?? null)],
      ["Pagamento revogado", revokedText(billing?.revokedReason ?? null)],
    ])
  );
  return billing === null
    ? dom.el(
        "div",
        {},
        shown,
        dom.el("p", { class: "hint" }, "Sem assinatura paga.")
      )
    : shown;
}

function quotaTable(dom: Dom, report: OrganizationDiagnostics) {
  return table(
    dom,
    "Uso contra o limite do plano",
    ["Cota", "Uso", "Limite", "Situação"],
    report.quotas.map((quota) => [
      quotaText(quota.key),
      String(quota.used),
      String(quota.limit),
      dom.el(
        "span",
        {
          class:
            quota.status === OK_STATUS
              ? "quota-status quota-ok"
              : "quota-status",
        },
        quotaStatusText(quota.status)
      ),
    ]),
    "quotas"
  );
}

function grantsBlock(dom: Dom, report: OrganizationDiagnostics) {
  if (report.grants.length === 0) {
    return dom.el("p", {}, "Nenhuma liberação temporária.");
  }
  const raised = report.entitlements.raisedByGrant;
  return dom.el(
    "div",
    {},
    table(
      dom,
      "Liberações temporárias",
      ["Recurso", "Valor", "Começa", "Acaba", "Revogada em"],
      report.grants.map((grant) => [
        entitlementText(grant.key),
        grantValueText(grant.limitValue, grant.flagValue),
        brasiliaDay(grant.startsAt),
        brasiliaDay(grant.expiresAt),
        brasiliaDay(grant.revokedAt),
      ])
    ),
    dom.el(
      "p",
      {},
      raised.length === 0
        ? "Nenhum recurso está acima do plano por liberação temporária agora."
        : `Acima do plano por liberação temporária agora: ${raised.map(entitlementText).join(", ")}.`
    )
  );
}

function attentionBlock(dom: Dom, report: OrganizationDiagnostics) {
  if (report.attention.length === 0) {
    return dom.el("p", {}, "Nenhum aviso automático nesta loja.");
  }
  return dom.el(
    "ul",
    { class: "attention" },
    ...report.attention.map((item) =>
      dom.el("li", {}, attentionText(item.code))
    )
  );
}

function subheading(dom: Dom, text: string) {
  return dom.el("h3", {}, text);
}

/**
 * Loja (AC-5): the diagnostics as the server reports them, field by field. The page computes nothing of its own:
 * no state from a date, no plan from a state, no total; a code it does not know is said to be unknown. The one
 * line left once the report is in tells when it was read (the support needs the moment), and it is the same line a
 * screen reader hears.
 */
export function diagnosticsView(
  dom: Dom,
  api: Api,
  now: () => Date,
  onRead?: (organization: { id: string; name: string }) => void
): DiagnosticsView {
  const notice = createNotice(dom);
  const title = dom.el("h2", { id: "loja-titulo", tabindex: "-1" }, "Loja");
  const body = dom.el("div", { class: "report" });
  const reread = dom.el(
    "button",
    { class: "secondary", hidden: "", type: "button" },
    "Reler a loja"
  );
  const element = dom.el(
    "section",
    { "aria-labelledby": "loja-titulo", class: "area", hidden: "" },
    title,
    notice.element,
    reread,
    body
  );
  let turn = 0;

  const render = (report: OrganizationDiagnostics) => {
    dom.fill(
      title,
      "Loja: ",
      storeName(dom, report.organization.name, report.organization.id)
    );
    dom.fill(
      body,
      storeFacts(dom, report),
      subheading(dom, "Plano e assinatura"),
      planFacts(dom, report),
      subheading(dom, "Uso e limites"),
      quotaTable(dom, report),
      subheading(dom, "Liberações temporárias"),
      grantsBlock(dom, report),
      subheading(dom, "O que pede atenção"),
      attentionBlock(dom, report)
    );
  };

  let current: { id: string; name: string } | null = null;
  let reading = false;

  const read = async (
    organization: { id: string; name: string },
    mine: number,
    askedByPerson: boolean
  ) => {
    const answer = await api.get<OrganizationDiagnostics>(
      `/api/organizations/${encodeURIComponent(organization.id)}/diagnostics`
    );
    if (mine !== turn) {
      return;
    }
    reading = false;
    if (!answer.ok) {
      const text = PROBLEM_TEXT[answer.problem];
      if (NOT_FIXED_BY_READING.has(answer.problem)) {
        reread.setAttribute("hidden", "");
      } else {
        reread.removeAttribute("hidden");
        reread.setAttribute("aria-disabled", "false");
      }
      if (askedByPerson) {
        notice.alert(text);
      } else {
        notice.readFailed(text);
      }
      return;
    }
    reread.setAttribute("hidden", "");
    notice.status(`Lida em ${brasiliaMoment(now())}`);
    render(answer.data);
    if (askedByPerson) {
      title.focus();
    }
    onRead?.(answer.data.organization);
  };

  reread.addEventListener("click", () => {
    if (reading || current === null) {
      return;
    }
    reading = true;
    reread.setAttribute("aria-disabled", "true");
    notice.status("Carregando a loja…");
    read(current, turn, true);
  });

  return {
    element,
    show: async (organization) => {
      turn += 1;
      current = organization;
      reading = true;
      element.removeAttribute("hidden");
      dom.fill(
        title,
        "Loja: ",
        storeName(dom, organization.name, organization.id)
      );
      body.replaceChildren();
      reread.setAttribute("hidden", "");
      title.focus();
      notice.status("Carregando a loja…");
      await read(organization, turn, false);
    },
  };
}
