import { type Api, PROBLEM_TEXT } from "../api";
import { environmentText, type ScreenTools } from "../app";
import { facts } from "../blocks";
import { hasControlCharacter, labelName, storeName } from "../dom";
import { buttonRow, effectLine, recordLine } from "../effect-lines";
import { firstReadReload } from "../first-read-reload";
import {
  auditEventText,
  brasiliaMomentText,
  caseKindText,
  caseStatusText,
} from "../format";
import { hideReloads, keepOnly } from "../kept-panel";
import { createNotice } from "../notice";
import { panelScreen } from "../panel-screen";
import { RECORD_LABEL } from "../record-label";
import { caseProblemText, writeMayHaveHappened } from "../refusal";
import { RELOAD_CASE, reloadButton } from "../refused-reload";
import { textCount } from "../text-count";
import type { ClosedSupportCase, SupportCaseDetail } from "../types";
import { type AccessMessage, type AccessView, accessView } from "./access";
import { newCaseLink, storePath } from "./case-links";
import { entitlementsView, type GrantScreen } from "./entitlements";
import { storeActionsView, storeScreen } from "./store-actions";

/** The server's limit for a resolution (`MAX_CASE_RESOLUTION_LENGTH`), in characters as a person counts them. */
export const MAX_RESOLUTION_LENGTH = 500;

export const CLOSE_EFFECT =
  "Fechar o atendimento revoga todos os acessos temporários dele. Atendimento fechado não reabre.";
export const CLOSE_UNDO = "Não: isso não poderá ser desfeito.";
const CLOSE_AUDIT =
  "O fechamento fica na auditoria com o seu e-mail e o atendimento.";
export const CLOSE_UNKNOWN =
  "Não deu para confirmar se o atendimento foi fechado. Recarregue o atendimento para ver o estado antes de tentar de novo.";
export const CLOSED_NOT_SHOWN =
  "O atendimento foi fechado, mas não deu para mostrá-lo de novo. Use Recarregar o atendimento.";
const RESOLUTION_REFUSED =
  "A resolução não foi aceita: use até 500 caracteres, sem caracteres de controle nem quebra de linha.";

type Case = SupportCaseDetail["case"];

/** The buttons of the review a close is sent from. */
interface CloseButtons {
  back: HTMLButtonElement;
  confirm: HTMLButtonElement;
  reload: HTMLButtonElement;
}

type StorePanel = "internal" | "plan" | "suspension";

/** The store panel that sends a command to this path, and says its answer. */
function panelOf(path: string): StorePanel {
  if (path.includes("/entitlement-grants")) {
    return "plan";
  }
  return path.endsWith("/classification") ? "internal" : "suspension";
}

/** Why a resolution typed here would be refused by the server, or null when it would be taken. */
function resolutionProblem(text: string): string | null {
  if ([...text].length > MAX_RESOLUTION_LENGTH) {
    return `A resolução aceita até ${MAX_RESOLUTION_LENGTH} caracteres.`;
  }
  if (hasControlCharacter(text)) {
    return "A resolução não aceita caracteres de controle nem quebra de linha.";
  }
  return null;
}

/**
 * The screen of one support case (AC-P1.5, AC-P1.6): what it is, its history (read when the screen opens, not
 * audited) and, while it is open, the one action of this part: closing it, reviewed in two steps on the screen. The
 * close is one request per click; a case already closed is said to have been, and a closed case offers no action.
 */
export function caseView(tools: ScreenTools): HTMLElement {
  const { api, can, context, dom, who } = tools;
  const notice = createNotice(dom);
  const screenTitle = dom.el(
    "h2",
    { id: "caso-titulo", tabindex: "-1" },
    "Dados do atendimento"
  );
  const body = dom.el("div", { class: "case" });
  const caseId = context.id;
  let turn = 0;
  // the latest read asked for when a close ended without a certain answer: it and the earlier ones are not drawn
  let doubted = 0;
  let access: AccessView | null = null;
  const grantScreen: GrantScreen = {
    ...panelScreen(() => turn),
    answered: (line) => answered(line),
    ended: new Map(),
    sentIds: new Map(),
  };
  const storePanelsScreen = storeScreen(
    () => turn,
    (line) => answered(line)
  );
  const area = dom.el("section", {
    "aria-labelledby": "caso-titulo",
    class: "area",
  });
  const placeReload = (button: HTMLElement | null) =>
    dom.fill(area, screenTitle, notice.element, button, body);
  const firstRead = firstReadReload(dom, placeReload, () =>
    load(undefined, true)
  );

  const reread = () => load(undefined, true);

  // what of the case on screen a close makes false
  let openState: Element | undefined;
  let drawnGrants: HTMLElement | null = null;
  let drawnClose: HTMLElement | null = null;
  const storePanels: Record<StorePanel, HTMLElement | null> = {
    internal: null,
    plan: null,
    suspension: null,
  };
  // the panels with an answer to say: unanswered when the close was sent, or sending after it
  const unanswered: Record<StorePanel, number> = {
    internal: 0,
    plan: 0,
    suspension: 0,
  };
  const owed = new Set<StorePanel>();
  // where a store panel said the answer of a command, since the close was sent
  const answers = new Set<HTMLElement>();
  // said before the close was sent
  const earlier = new Set<HTMLElement>();
  const owedFromNow = () => {
    for (const line of answers) {
      earlier.add(line);
    }
    answers.clear();
    owed.clear();
    for (const [panel, count] of Object.entries(unanswered)) {
      if (count > 0) {
        owed.add(panel as StorePanel);
      }
    }
  };
  const counted = async <T>(path: string, command: () => Promise<T>) => {
    const panel = panelOf(path);
    unanswered[panel] += 1;
    owed.add(panel);
    try {
      return await command();
    } finally {
      unanswered[panel] -= 1;
    }
  };
  const storeTools: ScreenTools = {
    ...tools,
    api: {
      ...api,
      delete: <T>(path: string) => counted(path, () => api.delete<T>(path)),
      post: <T>(...request: Parameters<Api["post"]>) =>
        counted(request[0], () => api.post<T>(...request)),
    },
  };

  // after a close the screen cannot show: its own reload button is the only one, and, once the case is known to be
  // closed, a panel that has had every answer it was owed keeps nothing but its title and what it said
  let onlyReloadShown = false;
  let closedNotShown = false;
  // a notice is a box around its two lines, and only a line takes the focus
  const lineWithText = (said: HTMLElement[]) =>
    said
      .flatMap((element) =>
        element.hasAttribute("tabindex")
          ? [element]
          : ([...element.children] as HTMLElement[])
      )
      .filter((line) => line.textContent !== "")
      .at(-1);
  /** Where the focus goes when a part taken off the screen had it; null when none did. */
  const trimPanels = (): HTMLElement | null => {
    if (!onlyReloadShown) {
      return null;
    }
    const focused = dom.document.activeElement;
    let refuge: HTMLElement | null = null;
    for (const [name, panel] of Object.entries(storePanels)) {
      if (panel === null) {
        continue;
      }
      hideReloads(panel);
      // a line emptied by a later sentence says nothing
      const standing = (lines: Set<HTMLElement>) =>
        [...lines].filter(
          (line) => panel.contains(line) && line.textContent !== ""
        );
      // the last answer can say nothing on screen: what the panel had said then stays
      const since = standing(answers);
      const said = since.length === 0 ? standing(earlier) : since;
      const [title] = panel.children;
      // a panel still owed another answer is not trimmed yet: that sentence would be said into a hidden part
      const answeredAll =
        owed.has(name as StorePanel) && unanswered[name as StorePanel] === 0;
      if (
        closedNotShown &&
        answeredAll &&
        title &&
        keepOnly(panel, [title, ...said], focused)
      ) {
        refuge = lineWithText(said) ?? screenTitle;
      }
    }
    return refuge;
  };
  const answered = (line: HTMLElement | null) => {
    if (line !== null) {
      answers.add(line);
    }
    const refuge = trimPanels();
    if (refuge !== null) {
      // a line said on a replaced panel is not on screen to take it
      (line !== null && body.contains(line) ? line : refuge).focus();
    }
  };

  let reloadOffered = false;
  // the button last shown inside a review; with two closes in flight, not the one of the answer being handled
  let reloadInReview: HTMLElement | null = null;
  // the notice's own spacing keeps the button off the case's facts below it
  const reloadByNotice = dom.el(
    "div",
    { class: "notice" },
    reloadButton(dom, reread, () => false)
  );
  const withdrawReload = () => {
    if (reloadOffered) {
      reloadOffered = false;
      placeReload(null);
    }
  };
  /** After a close whose outcome the screen cannot show, the only way on is to read the case again. */
  const showOnlyReload = ({ back, confirm, reload }: CloseButtons) => {
    confirm.setAttribute("hidden", "");
    back.setAttribute("hidden", "");
    reload.removeAttribute("hidden");
    // another answer may have redrawn the case meanwhile, taking this review off the screen
    if (body.contains(reload)) {
      reloadInReview = reload;
    }
    // exactly one on screen: a confirmed close may also have hidden the whole panel of a later review
    if (body.contains(reloadInReview) && !drawnClose?.hasAttribute("hidden")) {
      withdrawReload();
    } else {
      reloadOffered = true;
      placeReload(reloadByNotice);
    }
    onlyReloadShown = true;
    trimPanels();
  };

  // set from a confirmed close until the case is drawn again
  let closedBy: CloseButtons | null = null;
  // with no certain answer to the close, a read asked for before that says nothing about how it ended
  const doubtEarlierReads = () => {
    if (closedBy === null) {
      doubted = turn;
    }
  };
  const takeStaleOff = () => {
    if (closedBy === null) {
      return;
    }
    const { reload } = closedBy;
    // a panel says the answer of its command: hiding it would lose an answer not yet read
    const idlePanels = Object.entries(storePanels)
      .filter(([panel]) => !owed.has(panel as StorePanel))
      .map(([, element]) => element);
    // of the close panel on screen only the reload button stays, when it is the one that sent the close
    const closeParts = drawnClose?.contains(reload)
      ? [...drawnClose.children].filter((part) => !part.contains(reload))
      : [drawnClose];
    // a case already drawn as closed says nothing false about itself
    const openFacts = openState ? [openState, drawnGrants] : [];
    for (const part of [...openFacts, ...idlePanels, ...closeParts]) {
      part?.setAttribute("hidden", "");
    }
    closedNotShown = true;
    showOnlyReload(closedBy);
  };

  const byWhom = (principalId: string) =>
    principalId === who.principal.id ? "você" : "outro operador";

  const header = (item: Case) => {
    const link =
      can("organization:diagnose") && storePath(item.organizationId) !== null
        ? dom.el(
            "a",
            {
              class: "store-link",
              href: storePath(item.organizationId) ?? "/lojas",
            },
            "Ver loja"
          )
        : null;
    const support = item.kind === "support";
    const pairs: [string, Node | string][] = [
      [
        "Loja",
        dom.el(
          "span",
          {},
          storeName(dom, item.organizationName, item.organizationId),
          link === null ? "" : " ",
          link
        ),
      ],
      ["Tipo", caseKindText(item.kind)],
      ["Estado", caseStatusText(item.status)],
      ["Aberto em", brasiliaMomentText(item.openedAt)],
      [
        "Aberto por",
        byWhom(item.openedBy) === "você" ? "Você" : "Outro operador",
      ],
      [
        "Motivo",
        support
          ? item.reason
          : "Este é um pedido de dados: veja em Pedidos de dados.",
      ],
    ];
    if (support && item.context !== null) {
      pairs.push(["Contexto", item.context]);
    }
    if (item.status === "closed") {
      pairs.push(["Fechado em", brasiliaMomentText(item.closedAt)]);
      pairs.push(["Resolução", item.resolution ?? "Sem resolução escrita."]);
    }
    const list = facts(dom, pairs);
    const stateRow = pairs.findIndex(([name]) => name === "Estado");
    openState = item.status === "open" ? list.children[stateRow] : undefined;
    return list;
  };

  const noGrantNextStep = (item: Case): (HTMLElement | string)[] => {
    if (item.kind !== "support" || item.status !== "open") {
      return can("organization:diagnose")
        ? [
            "Para ver os clientes de uma loja, abra um atendimento de suporte em ",
            dom.el("a", { href: "/lojas" }, "Lojas"),
            ".",
          ]
        : [
            "Para ver os clientes de uma loja, use ",
            dom.el("a", { href: "/casos/novo" }, "Abrir atendimento"),
            ".",
          ];
    }
    if (!can("tenant_access:grant")) {
      return [
        "Quem pode dar o acesso temporário é outra pessoa do painel: veja o que você pode fazer em ",
        dom.el("a", { href: "/configuracoes" }, "Minha conta e permissões"),
        ".",
      ];
    }
    return [
      "Para ver os clientes da loja (com dados escondidos), use Dar acesso aos clientes, em Ver clientes da loja, acima: o acesso acaba sozinho e fica registrado.",
    ];
  };

  const history = (detail: SupportCaseDetail) => {
    const grants = detail.grants.map((grant) => {
      let state = "vencido";
      if (grant.revokedAt !== null) {
        state = `encerrado em ${brasiliaMomentText(grant.revokedAt)}`;
      } else if (grant.active) {
        state = "ativo";
      }
      return dom.el(
        "li",
        {},
        `Acesso temporário de ${brasiliaMomentText(grant.startsAt)} até ${brasiliaMomentText(grant.expiresAt)}: ${state}.`
      );
    });
    const events = detail.audit.map((entry) =>
      dom.el(
        "li",
        {},
        `${brasiliaMomentText(entry.createdAt)} · ${auditEventText(entry.eventType)} · por ${byWhom(entry.principalId)}`
      )
    );
    drawnGrants =
      grants.length === 0
        ? dom.el(
            "p",
            {},
            "Nenhum acesso temporário neste atendimento. ",
            ...noGrantNextStep(detail.case)
          )
        : dom.el("ul", {}, ...grants);
    return dom.el(
      "section",
      { "aria-labelledby": "historico-titulo", class: "history" },
      dom.el(
        "h3",
        { id: "historico-titulo" },
        "O que foi feito neste atendimento"
      ),
      drawnGrants,
      events.length === 0
        ? dom.el(
            "p",
            {},
            "Nada registrado ainda. Cada ação feita neste atendimento aparece aqui."
          )
        : dom.el("ul", {}, ...events)
    );
  };

  const accessSection = (detail: SupportCaseDetail) => {
    access = accessView(tools, detail.case, detail.grants, {
      reload: async (message: AccessMessage) => {
        const asked = turn + 1;
        if (await load(() => access?.say(message))) {
          return "shown";
        }
        return asked <= doubted ? "setAside" : "failed";
      },
    });
    return access?.element ?? null;
  };

  const actions = (detail: SupportCaseDetail) => {
    const item = detail.case;
    access?.discard();
    access = null;
    storePanels.internal = null;
    storePanels.plan = null;
    storePanels.suspension = null;
    drawnClose = null;
    if (item.kind !== "support") {
      return dom.el(
        "p",
        { class: "hint" },
        "Atendimento de privacidade: aqui ele é só leitura. Ele é conduzido e fechado em Pedidos de dados."
      );
    }
    if (item.status !== "open") {
      return dom.el(
        "div",
        { class: "closed-case" },
        dom.el(
          "p",
          { class: "hint closing-line" },
          `Atendimento fechado em ${brasiliaMomentText(item.closedAt)}. Para agir de novo, abra outro atendimento.`
        ),
        newCaseLink(dom, item.organizationId),
        accessSection(detail)
      );
    }
    const mayAct = can("organization:suspend") || can("organization:classify");
    const store = mayAct
      ? storeActionsView(storeTools, item, reread, storePanelsScreen)
      : null;
    const entitlements = can("billing:operate")
      ? entitlementsView(storeTools, item, reread, grantScreen)
      : null;
    storePanels.internal = store?.internal ?? null;
    storePanels.plan = entitlements;
    storePanels.suspension = store?.suspension ?? null;
    drawnClose = closePanel(item);
    return dom.el(
      "div",
      { class: "case-actions" },
      store?.suspension,
      entitlements,
      accessSection(detail),
      store?.internal,
      drawnClose
    );
  };

  const render = (detail: SupportCaseDetail) => {
    // the close's notice goes with its button, whichever read draws the case again
    if (onlyReloadShown) {
      notice.clear();
    }
    closedBy = null;
    closedNotShown = false;
    onlyReloadShown = false;
    answers.clear();
    earlier.clear();
    withdrawReload();
    dom.fill(body, header(detail.case), actions(detail), history(detail));
  };

  /**
   * Reads the case; with `after`, says how the action before ended once the case is shown again. False when the case
   * could not be shown (the failure is already said).
   */
  const load = async (
    after?: () => void,
    focusTitle = false
  ): Promise<boolean> => {
    turn += 1;
    const mine = turn;
    if (after === undefined) {
      notice.status("Carregando o atendimento…");
    }
    const answer = await api.get<SupportCaseDetail>(
      `/api/support-cases/${encodeURIComponent(caseId ?? "")}`
    );
    if (mine !== turn) {
      return true;
    }
    if (mine <= doubted) {
      return false;
    }
    if (!answer.ok) {
      firstRead.failed(answer.problem);
      takeStaleOff();
      notice.alert(caseProblemText(answer.problem));
      return false;
    }
    if (
      typeof answer.data?.case?.id !== "string" ||
      !Array.isArray(answer.data.audit) ||
      !Array.isArray(answer.data.grants)
    ) {
      firstRead.failed("failed");
      takeStaleOff();
      notice.alert(PROBLEM_TEXT.failed);
      return false;
    }
    firstRead.drawn();
    render(answer.data);
    if (after === undefined) {
      notice.clear();
    } else {
      after();
    }
    if (focusTitle) {
      screenTitle.focus();
    }
    return true;
  };

  function closePanel(item: Case): HTMLElement {
    const panel = dom.el("section", {
      "aria-labelledby": "fechar-titulo",
      class: "action-panel",
    });
    const resolution = dom.el("input", {
      "aria-describedby": "resolucao-erro resolucao-contador resolucao-dica",
      autocomplete: "off",
      id: "resolucao",
      name: "resolucao",
      type: "text",
    });
    const resolutionError = dom.el("p", {
      "aria-live": "polite",
      class: "field-error",
      id: "resolucao-erro",
    });
    const { counter, count, warning } = textCount(
      dom,
      "resolucao",
      "Resolução",
      MAX_RESOLUTION_LENGTH
    );
    let sending = false;
    let typed = "";

    const title = (text: string) =>
      dom.el("h3", { id: "fechar-titulo", tabindex: "-1" }, text);

    const start = () => {
      const open = dom.el(
        "button",
        { class: "secondary", type: "button" },
        "Fechar atendimento"
      );
      open.addEventListener("click", () => showForm());
      dom.fill(
        panel,
        title("Fechar atendimento"),
        dom.el(
          "p",
          { class: "hint" },
          `Atendimento aberto em ${brasiliaMomentText(item.openedAt)}.`
        ),
        effectLine(dom, "closeCase"),
        buttonRow(dom, open),
        recordLine(dom, CLOSE_AUDIT)
      );
    };

    const showForm = (error = "") => {
      const next = dom.el("button", { type: "submit" }, "Revisar o fechamento");
      const back = dom.el(
        "button",
        { class: "secondary", type: "button" },
        "Cancelar"
      );
      back.addEventListener("click", () => {
        start();
        panel.querySelector("button")?.focus();
      });
      const form = dom.el(
        "form",
        { class: "search", novalidate: "" },
        dom.el("label", { for: "resolucao" }, "Resolução (opcional)"),
        resolution,
        resolutionError,
        counter,
        warning,
        dom.el(
          "p",
          { class: "hint", id: "resolucao-dica" },
          "Como o atendimento terminou, curto e sem dado pessoal do cliente. Fica no registro do atendimento."
        ),
        dom.el("div", { class: "button-row" }, next, back)
      );
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const text = resolution.value.trim();
        const problem = resolutionProblem(text);
        if (problem !== null) {
          showError(problem);
          return;
        }
        typed = text;
        review();
      });
      resolutionError.textContent = "";
      resolution.removeAttribute("aria-invalid");
      dom.fill(
        panel,
        title("Fechar o atendimento"),
        effectLine(dom, "closeCase"),
        form,
        recordLine(dom, CLOSE_AUDIT)
      );
      if (error === "") {
        resolution.focus();
      } else {
        showError(error);
      }
    };

    const showError = (text: string) => {
      resolutionError.textContent = text;
      resolution.setAttribute("aria-invalid", "true");
      resolution.focus();
    };

    const review = () => {
      const confirm = dom.el(
        "button",
        { class: "destructive", type: "button" },
        "Confirmar o fechamento do atendimento"
      );
      const back = dom.el(
        "button",
        { class: "secondary", type: "button" },
        "Voltar"
      );
      const reload = dom.el(
        "button",
        { class: "secondary", hidden: "", type: "button" },
        RELOAD_CASE
      );
      const heading = title("Revise antes de fechar");
      back.addEventListener("click", () => {
        if (!sending) {
          showForm();
        }
      });
      reload.addEventListener("click", () => {
        load(undefined, true);
      });
      confirm.addEventListener("click", () => {
        if (!sending) {
          close({ back, confirm, reload });
        }
      });
      dom.fill(
        panel,
        heading,
        facts(dom, [
          ["Ambiente", environmentText(context)],
          ["Loja", storeName(dom, item.organizationName, item.organizationId)],
          [
            "Atendimento",
            `Aberto em ${brasiliaMomentText(item.openedAt)}: ${labelName(item.reason, 120)}`,
          ],
          ["Resolução", typed === "" ? "Sem resolução escrita." : typed],
          ["O que acontece", CLOSE_EFFECT],
          ["Dá para desfazer", CLOSE_UNDO],
          [RECORD_LABEL, CLOSE_AUDIT],
        ]),
        dom.el("div", { class: "button-row" }, confirm, back, reload)
      );
      heading.focus();
    };

    const onlyReload = (buttons: CloseButtons) => {
      sending = true;
      showOnlyReload(buttons);
    };

    const close = async (buttons: CloseButtons) => {
      sending = true;
      buttons.confirm.setAttribute("aria-disabled", "true");
      buttons.back.setAttribute("aria-disabled", "true");
      owedFromNow();
      notice.status("Fechando o atendimento…");
      const answer = await api.post<ClosedSupportCase>(
        `/api/support-cases/${encodeURIComponent(item.id)}/close`,
        { resolution: typed }
      );
      if (answer.ok && answer.data?.status === "closed") {
        const said = answer.data.changed
          ? "Atendimento fechado. Os acessos temporários dele foram revogados."
          : "Este atendimento já estava fechado.";
        // the access ended with the case, so taking it off the screen must not depend on the read below, which may fail
        access?.closeWithCase();
        closedBy = buttons;
        if (!(await load(() => notice.success(said)))) {
          onlyReload(buttons);
          notice.alert(CLOSED_NOT_SHOWN);
        }
        return;
      }
      sending = false;
      buttons.confirm.setAttribute("aria-disabled", "false");
      buttons.back.setAttribute("aria-disabled", "false");
      if (!answer.ok && answer.problem === "invalid") {
        notice.clear();
        showForm(RESOLUTION_REFUSED);
        return;
      }
      if (answer.ok || writeMayHaveHappened(answer)) {
        // the request may have reached the server: the state is read again before anything is tried
        doubtEarlierReads();
        onlyReload(buttons);
        notice.alert(CLOSE_UNKNOWN);
        return;
      }
      notice.alert(caseProblemText(answer.problem));
    };

    resolution.addEventListener("input", () => {
      resolutionError.textContent = "";
      resolution.removeAttribute("aria-invalid");
      count(resolution.value);
    });
    start();
    return panel;
  }

  if (caseId === null) {
    notice.alert("Este atendimento não foi encontrado.");
  } else {
    load();
  }
  placeReload(null);
  return area;
}
