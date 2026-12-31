// @vitest-environment happy-dom
import type { BillingPlanView } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { REREAD_EVERY_MS } from "./subscription-model";
import { SubscriptionPage } from "./subscription-page";
import { OFFER_TITLE_ID, PIX_TITLE_ID } from "./subscription-parts";

const readPlan = vi.fn();
const startCheckout = vi.fn();

vi.mock("../app-shell/signed-in-email", () => ({
  useSignedInUser: () => ({ email: null, name: null }),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: {
      readPlan: (input: unknown, options: unknown) => readPlan(input, options),
      startCheckout: (input: unknown) => startCheckout(input),
    },
  },
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const FREE = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 30, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card", "pix_automatic"],
    prices: [
      { amount: "24.90", cycleMonths: 1 },
      { amount: "249.00", cycleMonths: 12 },
    ],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 10 },
} as BillingPlanView;
const WAITING = { ...FREE, state: "trial_setup" } as BillingPlanView;

const SUBMIT = { name: /Começar|Assinar/ };
const CHOOSE_AGAIN = { name: "Escolher outra forma de pagamento" };

/** The app's header ends at 48; the bar of destinations starts at 586 of a window 640 high. */
const HEADER_BOTTOM = 48;
const WINDOW_HEIGHT = 640;
const BAR = { height: 54, top: 586 };
const NO_BAR = { height: 0, top: 0 };
const TITLE_HEIGHT = 20;

let titleTop = 0;
let pageHeight = 0;
let bar = BAR;
const scrolled: { id: string; options: unknown }[] = [];

// happy-dom lays nothing out: the test says where the title, the header and the bar are
function boxOf(element: Element): DOMRect {
  if (element.id === PIX_TITLE_ID || element.id === OFFER_TITLE_ID) {
    return new DOMRect(0, titleTop, 200, TITLE_HEIGHT);
  }
  if (element.hasAttribute("data-app-header")) {
    return new DOMRect(0, 0, 320, HEADER_BOTTOM);
  }
  if (element.hasAttribute("data-bottom-bar")) {
    return new DOMRect(0, bar.top, 320, bar.height);
  }
  return new DOMRect();
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const shell: Element[] = [];

function addToShell(tag: string, attribute: string) {
  const element = document.createElement(tag);
  element.setAttribute(attribute, "");
  document.body.append(element);
  shell.push(element);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-12-15T15:00:00.000Z"),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  readPlan.mockReset();
  startCheckout.mockReset();
  planRead.clear();
  titleTop = 0;
  pageHeight = 2000;
  Object.defineProperty(document.documentElement, "scrollHeight", {
    configurable: true,
    get: () => pageHeight,
  });
  bar = BAR;
  scrolled.length = 0;
  vi.stubGlobal("innerHeight", WINDOW_HEIGHT);
  addToShell("header", "data-app-header");
  addToShell("nav", "data-bottom-bar");
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return boxOf(this);
    }
  );
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    function (this: HTMLElement, options?: unknown) {
      scrolled.push({ id: this.id, options });
    }
  );
});

afterEach(() => {
  cleanup();
  for (const element of shell.splice(0)) {
    element.remove();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(document.documentElement, "scrollHeight");
});

async function open(plan: BillingPlanView) {
  readPlan.mockResolvedValue(plan);
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      <SubscriptionPage />
    </StaticOrganizationProvider>
  );
  await advance(0);
}

/**
 * The browser drops the focus of a button that turns `disabled`; happy-dom keeps it, so the test lets go on submit.
 * `meanwhile` is what the person does while the call runs.
 */
async function makePixCode(meanwhile: () => void = () => undefined) {
  const submit = screen.getByRole("button", SUBMIT);
  fireEvent.click(screen.getAllByRole("radio")[3] as HTMLElement);
  await advance(0);
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: "Maria da Silva" },
  });
  fireEvent.change(screen.getByLabelText("CPF ou CNPJ"), {
    target: { value: "529.982.247-25" },
  });
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "maria@loja.test" },
  });
  let succeed: (value: unknown) => void = () => undefined;
  startCheckout.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        succeed = resolve;
      })
  );
  submit.focus();
  submit.closest("form")?.addEventListener("submit", () => submit.blur(), {
    once: true,
  });
  fireEvent.click(submit);
  await advance(0);
  meanwhile();
  succeed({ handoff: { emv: "000201", kind: "pix", url: null } });
  await advance(0);
}

/** A control that leaves the page takes its focus with it in the browser; happy-dom keeps it, so the test lets go. */
async function chooseAgain() {
  const button = screen.getByRole("button", CHOOSE_AGAIN);
  button.focus();
  fireEvent.click(button);
  if (document.activeElement === button) {
    button.blur();
  }
  await advance(0);
}

/** The person is on another control of the page when the change comes. */
function goElsewhere() {
  const other = document.createElement("button");
  document.body.append(other);
  shell.push(other);
  other.focus();
  return other;
}

const MOVES = [
  {
    async change() {
      await makePixCode();
    },
    async changeFromElsewhere() {
      let other: HTMLElement | null = null;
      await makePixCode(() => {
        other = goElsewhere();
      });
      return other;
    },
    heading: "Pix Automático",
    id: PIX_TITLE_ID,
    async prepare() {
      await open(FREE);
    },
  },
  {
    async change() {
      await chooseAgain();
    },
    async changeFromElsewhere() {
      const other = goElsewhere();
      fireEvent.click(screen.getByRole("button", CHOOSE_AGAIN));
      await advance(0);
      return other;
    },
    heading: "Plano Pro",
    id: OFFER_TITLE_ID,
    async prepare() {
      await open(WAITING);
    },
  },
];

describe.each(MOVES)("o título $heading, que entra e recebe o foco", (move) => {
  const title = () => screen.getByRole("heading", { name: move.heading });
  const scrolledToTitle = [{ id: move.id, options: { block: "start" } }];

  it.each([
    ["acima da tela", -53],
    ["atrás do cabeçalho", HEADER_BOTTOM - 1],
    ["atrás da barra de baixo", BAR.top - TITLE_HEIGHT + 1],
    ["abaixo da tela", WINDOW_HEIGHT + 100],
  ])("fora da vista (%s): a página rola até ele", async (_where, top) => {
    await move.prepare();
    titleTop = top;

    await move.change();

    expect(document.activeElement).toBe(title());
    expect(scrolled).toEqual(scrolledToTitle);
  });

  it.each([
    ["no meio", 200],
    ["rente ao cabeçalho", HEADER_BOTTOM],
    ["rente à barra de baixo", BAR.top - TITLE_HEIGHT],
  ])("inteiro na vista (%s): nada se move", async (_where, top) => {
    await move.prepare();
    titleTop = top;

    await move.change();

    expect(document.activeElement).toBe(title());
    expect(scrolled).toEqual([]);
  });

  it("sem a barra de baixo desenhada, a vista vai até o fim da janela", async () => {
    await move.prepare();
    bar = NO_BAR;
    titleTop = WINDOW_HEIGHT - TITLE_HEIGHT;

    await move.change();

    expect(document.activeElement).toBe(title());
    expect(scrolled).toEqual([]);
  });

  it("com o foco em outro lugar, a página não rola", async () => {
    await move.prepare();
    titleTop = -53;

    const other = await move.changeFromElsewhere();

    expect(title()).toBeTruthy();
    expect(document.activeElement).toBe(other);
    expect(scrolled).toEqual([]);
  });
});

describe("o título Pix Automático, que a página leva ao topo", () => {
  it("guarda folga para o contorno não ficar sob o cabeçalho", async () => {
    await open(FREE);
    await makePixCode();

    expect(
      screen.getByRole("heading", { name: "Pix Automático" }).classList
    ).toContain("scroll-mt-4");
  });
});

/*
 * The plan read that follows the Pix code changes the card above the title. A browser with no scroll anchoring keeps the
 * page where it was, and the title slides out.
 */
describe("o título Pix Automático, quando a releitura do plano muda o que está acima", () => {
  const title = () => screen.getByRole("heading", { name: "Pix Automático" });
  const scrolledToTitle = [{ id: PIX_TITLE_ID, options: { block: "start" } }];

  async function makePixCodeWithReadHeld() {
    await open(FREE);
    let answer: () => void = () => undefined;
    readPlan.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(WAITING);
        })
    );
    titleTop = 64;
    await makePixCode();
    expect(scrolled).toEqual([]);
    return async () => {
      answer();
      await advance(0);
    };
  }

  it("rola de novo até o título que saiu da vista", async () => {
    const reread = await makePixCodeWithReadHeld();
    titleTop = -40;

    await reread();

    expect(document.activeElement).toBe(title());
    expect(scrolled).toEqual(scrolledToTitle);
  });

  it("não move o título que continua na vista", async () => {
    const reread = await makePixCodeWithReadHeld();

    await reread();

    expect(scrolled).toEqual([]);
  });

  it("rola quando a página, menor, puxou a rolagem para o novo fim", async () => {
    vi.stubGlobal("scrollY", 340);
    const reread = await makePixCodeWithReadHeld();
    vi.stubGlobal("scrollY", 300);
    pageHeight = 300 + WINDOW_HEIGHT;
    titleTop = -40;

    await reread();

    expect(scrolled).toEqual(scrolledToTitle);
  });

  it("não puxa de volta quem subiu a tela enquanto a leitura não vinha", async () => {
    vi.stubGlobal("scrollY", 340);
    const reread = await makePixCodeWithReadHeld();
    vi.stubGlobal("scrollY", 100);
    titleTop = BAR.top + 10;

    await reread();

    expect(scrolled).toEqual([]);
  });

  it("não puxa de volta quem rolou a tela enquanto a leitura não vinha", async () => {
    const reread = await makePixCodeWithReadHeld();
    vi.stubGlobal("scrollY", 300);
    titleTop = -200;

    await reread();

    expect(scrolled).toEqual([]);
  });

  it("não rola para quem levou o foco a outro lugar", async () => {
    const reread = await makePixCodeWithReadHeld();
    const other = goElsewhere();
    titleTop = -40;

    await reread();

    expect(document.activeElement).toBe(other);
    expect(scrolled).toEqual([]);
  });

  it("só a primeira releitura conta: as seguintes não mexem na página", async () => {
    const reread = await makePixCodeWithReadHeld();
    await reread();
    titleTop = -40;
    readPlan.mockResolvedValue({ ...WAITING });

    await advance(REREAD_EVERY_MS);

    expect(scrolled).toEqual([]);
  });
});
