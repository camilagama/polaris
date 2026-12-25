// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { type ChangeEvent, type ReactNode, useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../lib/breakpoints";
import type { OrganizationLoad } from "../lib/current-organization-model";
import {
  type PlanNoticeRead,
  rememberPlanNotice,
} from "../subscription/plan-notice";
import { AppShell } from "./app-shell";
import { rememberFirstSteps } from "./first-steps";

const shell = vi.hoisted(() => ({
  billingSelfService: false,
  closedHere: null as string | null,
  leaveSessionOver: vi.fn(),
  legalMissing: false,
  load: { status: "loading" } as unknown,
  online: true,
  rejected: 0,
  sessionOver: false,
}));

vi.mock("../lib/current-organization", () => ({
  useOrganizationLoad: () => ({
    billingSelfService: shell.billingSelfService,
    load: shell.load,
    mediaThumbs: false,
    reload: () => undefined,
    select: () => undefined,
  }),
}));
vi.mock("../offline/runtime/session-ended", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/session-ended")
  >()),
  isSessionOver: () => shell.sessionOver,
  useSessionOver: () => shell.sessionOver,
}));
vi.mock("../offline/runtime/session-over", () => ({
  leaveSessionOver: shell.leaveSessionOver,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => ({ counts: { rejected: shell.rejected } }),
}));
vi.mock("../offline/runtime/offline-access-expired", () => ({
  OfflineAccessGate: ({ children }: { children: ReactNode }) => children,
  useOfflineAccessExpired: () => false,
}));
vi.mock("../offline/runtime/sync-status", () => ({
  SyncStatusMenuLine: () => null,
}));
vi.mock("../offline/runtime/logout-control", () => ({
  useLogout: () => ({}),
}));
vi.mock("./shell-header", () => ({
  ShellHeader: () => null,
  ShellLogoutNotices: () => null,
}));
vi.mock("./signed-in-email", () => ({ useSignedInEmail: () => null }));
vi.mock("./closed-store-notice", () => ({
  ClosedStoreNotice: () => <p>Esta loja foi encerrada</p>,
  useClosedStoreHere: () => shell.closedHere,
}));
vi.mock("../lib/legal-acceptance", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/legal-acceptance")>()),
  useLegalAcceptanceRequired: () => shell.legalMissing,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => shell.online,
}));
// a read of the plan that never answers: what the shell shows meanwhile is what these tests see
vi.mock("../lib/plan-read", () => ({
  planRead: { get: () => new Promise(() => undefined) },
}));

// one store per test: what the tab remembers of a store never reaches the next test
let stores = 0;
let org = "";
const NOW = new Date("2026-11-10T15:00:00.000Z");
const SESSION_TITLE = "Sua sessão acabou";
const ACCEPTANCE_REGION = "Falta aceitar os termos";
const MORE = /Mais/;
const TRIAL = /^Teste grátis/;
const STEPS = /^Primeiros passos/;
const PENDING = /Pendências/;
const TERMS = /Termos de Uso/;

function ready(id = org): OrganizationLoad {
  const current = { id, name: "Loja", role: "owner" } as never;
  return { current, organizations: [current], status: "ready" };
}

type ShellProps = Omit<Parameters<typeof AppShell>[0], "children" | "navId"> & {
  children?: ReactNode;
  navId?: Parameters<typeof AppShell>[0]["navId"];
};

function view({
  children = <p>a tela</p>,
  navId = "home",
  ...props
}: ShellProps) {
  return (
    <AppShell navId={navId} {...props}>
      {children}
    </AppShell>
  );
}

function draw(props: ShellProps = {}) {
  const drawn = render(view(props));
  return { ...drawn, again: () => drawn.rerender(view(props)) };
}

function onPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
}

function plan(
  state: PlanNoticeRead["state"],
  nextChargeOn: string | null = null
) {
  rememberPlanNotice(org, {
    accessEndsAt: null,
    limits: { variants: 50 },
    nextCharge: nextChargeOn === null ? null : { on: nextChargeOn },
    state,
    usage: { variants: 10 },
  } as PlanNoticeRead);
}

const menu = () => screen.getByRole("navigation", { name: "Principal" });
const bar = () => screen.getByRole("navigation", { name: "Destinos" });
const moreButton = () => within(bar()).getByRole("button", { name: MORE });
const inMenu = (name: string | RegExp) =>
  within(menu()).queryByRole("link", { name });
const menuLink = (name: string) => within(menu()).getByRole("link", { name });
const barLink = (name: string) => within(bar()).getByRole("link", { name });
const currentOf = (link: HTMLElement) => link.getAttribute("aria-current");
const marked = () =>
  [menu(), bar()].flatMap((nav) => [...nav.querySelectorAll("[aria-current]")]);
/** The foot of the menu carries `hidden` when it has nothing to show: what is in it is not on screen then. */
const footShows = (node: Element) =>
  node.closest('[data-slot="sidebar-footer"]')?.classList.contains("hidden") ===
  false;
const planCard = () => document.querySelector("[data-plan-card]");
const trialLine = () => screen.queryByRole("link", { name: TRIAL });
const stepsLine = () => screen.queryByRole("link", { name: STEPS });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  shell.billingSelfService = false;
  shell.closedHere = null;
  shell.leaveSessionOver.mockReset();
  shell.legalMissing = false;
  stores += 1;
  org = `loja-${stores}`;
  shell.load = ready();
  shell.online = true;
  shell.rejected = 0;
  shell.sessionOver = false;
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a casca: o menu do computador", () => {
  it("tem os quatro destinos que no celular ficam na barra de baixo", () => {
    draw();
    for (const name of ["Início", "Histórico", "Vender", "Estoque"]) {
      expect(inMenu(name)).not.toBeNull();
    }
  });

  it("marca só o destino aberto como a página atual", () => {
    draw({ navId: "inventory" });
    expect(currentOf(menuLink("Estoque"))).toBe("page");
    expect(currentOf(menuLink("Início"))).toBeNull();
  });

  it("sem registro recusado não oferece Pendências", () => {
    draw();
    expect(inMenu(PENDING)).toBeNull();
  });

  it("com um registro recusado, Pendências mostra o número 1 e o diz no nome", () => {
    shell.rejected = 1;
    draw();
    const link = inMenu("Pendências, 1 registro recusado");
    expect(link?.textContent).toBe("Pendências1");
  });

  it("o número vai até 99 por extenso e passa disso como 99+", () => {
    shell.rejected = 99;
    const drawn = draw();
    expect(inMenu(PENDING)?.textContent).toBe("Pendências99");
    shell.rejected = 100;
    drawn.again();
    expect(inMenu(PENDING)?.textContent).toBe("Pendências99+");
  });

  it("o número de recusados é só de Pendências", () => {
    shell.rejected = 3;
    draw();
    expect(inMenu("Produtos")?.textContent).toBe("Produtos");
    expect(menu().textContent?.split("3")).toHaveLength(2);
  });

  it("não repete os links legais, que no computador ficam no cabeçalho", () => {
    draw();
    expect(screen.queryByRole("link", { name: TERMS })).toBeNull();
  });
});

describe("a casca: a barra de baixo e a folha Mais", () => {
  it("numa tela da área do Estoque o marca sem dizer que é a página dele", () => {
    onPhone();
    const drawn = render(view({ navId: "products" }));
    expect(currentOf(barLink("Estoque"))).toBe("true");
    drawn.rerender(view({ navId: "inventory" }));
    expect(currentOf(barLink("Estoque"))).toBe("page");
  });

  it("Mais abre o resto do menu e diz que está aberto", () => {
    onPhone();
    draw();
    expect(moreButton().getAttribute("aria-expanded")).toBe("false");
    act(() => {
      fireEvent.click(moreButton());
    });
    expect(moreButton().getAttribute("aria-expanded")).toBe("true");
    const sheet = screen.getByRole("dialog", { name: "Mais" });
    expect(within(sheet).getByRole("link", { name: "Produtos" })).toBeTruthy();
  });

  it("a folha Mais traz os links legais à vista mesmo sem mais nada no pé", () => {
    onPhone();
    draw();
    act(() => {
      fireEvent.click(moreButton());
    });
    const sheet = screen.getByRole("dialog", { name: "Mais" });
    const terms = within(sheet).getByRole("link", { name: TERMS });
    expect(footShows(terms)).toBe(true);
  });

  it("com um só registro recusado, Mais já mostra o número", () => {
    onPhone();
    shell.rejected = 1;
    draw();
    expect(moreButton().textContent).toBe("1Mais");
  });
});

describe("a casca: sessão e aceite no meio do uso", () => {
  it("a sessão recusada com a tela em uso só avisa, sem sair sozinha", () => {
    const drawn = draw();
    shell.load = { atOpen: false, status: "session_ended" };
    drawn.again();
    expect(screen.getByRole("alert", { name: SESSION_TITLE })).toBeTruthy();
    expect(shell.leaveSessionOver).not.toHaveBeenCalled();

    cleanup();
    shell.load = { atOpen: true, status: "session_ended" };
    draw();
    expect(shell.leaveSessionOver).toHaveBeenCalledTimes(1);
  });

  it("o aceite que falta com a tela em uso só avisa, sem navegar sozinho", () => {
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => undefined);
    const drawn = draw();
    shell.load = { atOpen: false, status: "legal_acceptance_required" };
    drawn.again();
    expect(
      screen.getByRole("status", { name: ACCEPTANCE_REGION })
    ).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();

    cleanup();
    shell.load = { atOpen: true, status: "legal_acceptance_required" };
    draw();
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it("com a sessão acabada não pede também o aceite", () => {
    shell.sessionOver = true;
    shell.legalMissing = true;
    const drawn = draw();
    expect(screen.getByRole("status", { name: SESSION_TITLE })).toBeTruthy();
    expect(
      screen.queryByRole("status", { name: ACCEPTANCE_REGION })
    ).toBeNull();
    shell.sessionOver = false;
    drawn.again();
    expect(
      screen.getByRole("status", { name: ACCEPTANCE_REGION })
    ).toBeTruthy();
  });

  it("em Aparelhos a casca não repete o aviso de sessão que a tela já dá", () => {
    shell.sessionOver = true;
    const drawn = render(view({ navId: "settings", routeId: "devices" }));
    expect(screen.queryByRole("status", { name: SESSION_TITLE })).toBeNull();
    drawn.rerender(view({ navId: "settings", routeId: "home" }));
    expect(screen.getByRole("status", { name: SESSION_TITLE })).toBeTruthy();
  });
});

describe("a casca: a loja", () => {
  it("trocar de loja recomeça a tela, sem levar o que foi digitado na outra", () => {
    function Draft() {
      const [text, setText] = useState("");
      const type = useCallback(
        (event: ChangeEvent<HTMLInputElement>) => setText(event.target.value),
        []
      );
      return <input aria-label="Rascunho" onChange={type} value={text} />;
    }
    const drawn = draw({ children: <Draft /> });
    const field = () => screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(field(), { target: { value: "da primeira loja" } });
    shell.load = ready("outra-loja");
    drawn.again();
    expect(field().value).toBe("");
  });

  it("quando a lista de lojas não abre, nenhum destino fica marcado", () => {
    shell.load = { message: "Sem conexão.", status: "error" };
    const drawn = draw({ navId: "inventory" });
    expect(menuLink("Estoque")).toBeTruthy();
    expect(barLink("Estoque")).toBeTruthy();
    expect(marked()).toEqual([]);
    shell.load = ready();
    drawn.again();
    expect(marked()).toHaveLength(2);
  });

  it("com a loja encerrada, a tela que não depende de loja continua aberta", () => {
    shell.closedHere = org;
    const drawn = render(view({ requiresOrganization: false }));
    expect(screen.getByText("a tela")).toBeTruthy();
    drawn.rerender(view({}));
    expect(screen.queryByText("a tela")).toBeNull();
    expect(screen.getByText("Esta loja foi encerrada")).toBeTruthy();
  });
});

describe("a casca: o plano e os primeiros passos no pé do menu", () => {
  beforeEach(() => {
    shell.billingSelfService = true;
  });

  it("o cartão do plano Free aparece sozinho no pé, à vista", () => {
    plan("free");
    draw({ routeId: "home" });
    const card = planCard();
    expect(card).not.toBeNull();
    expect(footShows(card as Element)).toBe(true);
  });

  it("a venda não mostra o cartão do plano", () => {
    plan("free");
    const drawn = render(view({ routeId: "home" }));
    expect(planCard()).not.toBeNull();
    drawn.rerender(view({ navId: "sale", routeId: "sale" }));
    expect(planCard()).toBeNull();
  });

  it("com a sessão acabada o pé não mostra o teste grátis nem os passos", () => {
    plan("trialing", "2026-11-20");
    rememberFirstSteps(org, { firstProductId: "produto-1" });
    const drawn = draw({ routeId: "home" });
    expect(trialLine()).not.toBeNull();
    expect(stepsLine()).not.toBeNull();
    shell.sessionOver = true;
    drawn.again();
    expect(trialLine()).toBeNull();
    expect(stepsLine()).toBeNull();
  });

  it("na Assinatura o teste grátis aparece com conexão e some sem ela", () => {
    plan("trialing", "2026-11-20");
    const drawn = draw({ navId: "settings", routeId: "subscription" });
    expect(trialLine()?.textContent).toContain("1ª cobrança em 20/11");
    shell.online = false;
    drawn.again();
    expect(trialLine()).toBeNull();
  });

  it("os primeiros passos esperam a leitura do plano, para entrarem de uma vez", () => {
    rememberFirstSteps(org, { firstProductId: "produto-1" });
    const drawn = draw({ routeId: "home" });
    expect(stepsLine()).toBeNull();
    expect(trialLine()).toBeNull();
    act(() => plan("trialing", "2026-11-20"));
    drawn.again();
    expect(stepsLine()).not.toBeNull();
    expect(trialLine()).not.toBeNull();
  });
});
