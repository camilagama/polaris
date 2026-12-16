import { describe, expect, it } from "vitest";
import { focusAdded } from "./focus-added";
import type { Notice } from "./notice";
import {
  allElements,
  buttons,
  byId,
  byTag,
  FakeDocument,
  type FakeElement,
} from "./test-dom";
import {
  type Answer,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * "Carregar mais" on the four lists that have it (Atendimentos, Travas legais, Atendimentos de privacidade, Falhas
 * de envio) and "Escolher <loja>" on Atendimentos: the focus never stays on a control that is gone or hidden.
 */

const NOW = new Date("2026-11-05T15:00:00.000Z");
const GOOD_ID = "0199a0a0-0000-7000-8000-00000000c0de";
const OTHER_ID = "0199a0a0-0000-7000-8000-00000000c0df";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OTHER_STORE = "0199a0a0-0000-7000-8000-0000000000a2";
const NO_LINK_ID = "not-a-uuid";

const MORE = "cursor-1";
const COUNT_OF_ONE = /^1 /;

interface Screen {
  empty: () => Response;
  firstPage: (next: string | null) => Response;
  /** Two rows: the first has no control, the second has one. */
  mixed: () => Response;
  name: string;
  /** Mounts the list with the first page (always one row with a control, and more pages when `next` is set). */
  open: (answers: Answer[]) => ReturnType<typeof mount>;
  unit: RegExp;
  /** A page whose rows have a control, and one whose rows have none. */
  withControl: () => Response;
  withoutControl: (next?: string | null) => Response;
}

const supportCase = (id: string, kind = "support") => ({
  closedAt: null,
  id,
  kind,
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  organizationName: "Loja da Ana",
  reason: "Dono pediu ajuda",
  status: "open",
});

const hold = (id: string, organizationId: string) => ({
  id,
  organizationId,
  placedAt: "2026-10-01T15:00:00.000Z",
  placedBy: OWNER.principal.id,
  reviewAt: "2026-11-01T15:00:00.000Z",
  reviewDue: false,
  supportCaseId: GOOD_ID,
});

const privacyCase = (id: string) => ({
  dueAt: "2026-11-14T15:00:00.000Z",
  dueInDays: 9,
  id,
  openedAt: "2026-10-30T15:00:00.000Z",
  organizationId: STORE,
  organizationName: "Loja da Ana",
  overdue: false,
  requesterKind: "data_subject",
  requestType: "deletion",
  stage: "role_determined",
  status: "open",
});

const incident = (id: string) => ({
  cause: "retries_exhausted",
  deadEvents: 2,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id,
  kind: "queue_dead_letter",
  lastReference: "msg-123.abc:9",
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 7,
  subject: "billing.payment_confirmed",
});

const SCREENS: Screen[] = [
  {
    empty: () => json({ cases: [], next: null }),
    firstPage: (next) => json({ cases: [supportCase(GOOD_ID)], next }),
    mixed: () =>
      json({
        cases: [supportCase(NO_LINK_ID, "privacy"), supportCase(OTHER_ID)],
        next: null,
      }),
    name: "Atendimentos",
    open: (answers) =>
      mount(
        answers,
        json(OWNER),
        () => NOW,
        screenContext({ screen: "casos" })
      ),
    unit: /atendimento/,
    withControl: () => json({ cases: [supportCase(OTHER_ID)], next: null }),
    withoutControl: (next = null) =>
      json({ cases: [supportCase(NO_LINK_ID, "privacy")], next }),
  },
  {
    empty: () => json({ dueForReview: 0, holds: [], next: null }),
    firstPage: (next) =>
      json({ dueForReview: 0, holds: [hold("hold-a1", STORE)], next }),
    mixed: () =>
      json({
        dueForReview: 0,
        holds: [hold("hold-a2", NO_LINK_ID), hold("hold-a3", OTHER_STORE)],
        next: null,
      }),
    name: "Travas legais",
    open: (answers) =>
      mount(
        answers,
        json({
          ...OWNER,
          capabilities: [...OWNER.capabilities, "organization:legal_hold"],
        }),
        () => NOW,
        screenContext({ screen: "retencoes" })
      ),
    unit: /trava/,
    withControl: () =>
      json({
        dueForReview: 0,
        holds: [hold("hold-a3", OTHER_STORE)],
        next: null,
      }),
    withoutControl: (next = null) =>
      json({
        dueForReview: 0,
        holds: [hold("hold-a2", NO_LINK_ID)],
        next,
      }),
  },
  {
    empty: () => json({ cases: [], next: null }),
    firstPage: (next) => json({ cases: [privacyCase(GOOD_ID)], next }),
    mixed: () =>
      json({
        cases: [privacyCase(NO_LINK_ID), privacyCase(OTHER_ID)],
        next: null,
      }),
    name: "Privacidade",
    open: (answers) =>
      mount(
        answers,
        json({
          ...OWNER,
          capabilities: [...OWNER.capabilities, "privacy_case:manage"],
        }),
        () => NOW,
        screenContext({ screen: "privacidade" })
      ),
    unit: /atendimento/,
    withControl: () => json({ cases: [privacyCase(OTHER_ID)], next: null }),
    withoutControl: (next = null) =>
      json({ cases: [privacyCase(NO_LINK_ID)], next }),
  },
  {
    empty: () => json({ incidents: [], next: null }),
    firstPage: (next) => json({ incidents: [incident(GOOD_ID)], next }),
    mixed: () =>
      json({
        incidents: [incident(NO_LINK_ID), incident(OTHER_ID)],
        next: null,
      }),
    name: "Falhas de envio",
    open: (answers) =>
      mount(
        answers,
        json({
          ...OWNER,
          capabilities: ["operational_incident:read", "platform:read"],
        }),
        () => NOW,
        screenContext({ screen: "incidentes" })
      ),
    unit: /falha/,
    withControl: () => json({ incidents: [incident(OTHER_ID)], next: null }),
    withoutControl: (next = null) =>
      json({ incidents: [incident(NO_LINK_ID)], next }),
  },
];

const statusLine = (root: FakeElement): FakeElement => {
  const section = byTag(root, "section")[0] as FakeElement;
  const notice = allElements(section).find(
    (element) => element.getAttribute("class") === "notice"
  );
  const found = notice?.children.find(
    (element) => element.getAttribute("role") === "status"
  );
  if (found === undefined) {
    throw new Error("no status line");
  }
  return found;
};

const loadMore = async (root: FakeElement) => {
  const more = buttons(root, "Carregar mais")[0] as FakeElement;
  more.click();
  await flush();
  return more;
};

const linkTo = (root: FakeElement, path: string): FakeElement => {
  const found = byTag(root, "a").find(
    (link) => link.getAttribute("href")?.endsWith(path) === true
  );
  if (found === undefined) {
    throw new Error(`no link to ${path}`);
  }
  return found;
};

describe.each(SCREENS)("$name: Carregar mais", (screen) => {
  it("puts the focus on the count line when the last page has no control and the button is gone", async () => {
    const { document, root } = await screen.open([
      screen.firstPage(MORE),
      screen.withoutControl(),
    ]);

    const more = await loadMore(root);

    expect(more.hasAttribute("hidden")).toBe(true);
    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toMatch(screen.unit);
    expect(line.textContent).not.toContain("Carregar mais");
  });

  it("puts the focus on the count line when the last page is empty", async () => {
    const { document, root } = await screen.open([
      screen.firstPage(MORE),
      screen.empty(),
    ]);

    await loadMore(root);

    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toMatch(COUNT_OF_ONE);
  });

  it("puts the focus on the first control of the new rows", async () => {
    const { document, root } = await screen.open([
      screen.firstPage(MORE),
      screen.withControl(),
    ]);

    await loadMore(root);

    expect(document.activeElement === byTag(root, "a").at(-1)).toBe(true);
  });

  it("skips the rows with no control to reach the first one that has it", async () => {
    const { document, root } = await screen.open([
      screen.firstPage(MORE),
      screen.mixed(),
    ]);

    await loadMore(root);

    expect(document.activeElement === byTag(root, "a").at(-1)).toBe(true);
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(3);
  });

  it("keeps the focus on Carregar mais while there are more pages and the new rows have no control", async () => {
    const { document, root } = await screen.open([
      screen.firstPage(MORE),
      screen.withoutControl("cursor-2"),
    ]);

    const more = await loadMore(root);

    expect(more.hasAttribute("hidden")).toBe(false);
    expect(document.activeElement === more).toBe(true);
  });
});

describe("Atendimentos: Escolher a loja", () => {
  const organizations = (...names: string[]) =>
    json({
      next: null,
      organizations: names.map((name, index) =>
        summary({ id: index === 0 ? STORE : OTHER_STORE, name })
      ),
    });

  const filter = async (root: FakeElement, typed: string) => {
    byId(root, "casos-loja").value = typed;
    const button = buttons(root, "Filtrar")[0] as FakeElement;
    button.focus();
    button.click();
    await flush();
    return button;
  };

  const casesScreen = (answers: Answer[]) =>
    mount(answers, json(OWNER), () => NOW, screenContext({ screen: "casos" }));

  it("puts the focus on the count line when the search of the chosen store ends", async () => {
    const { document, root } = await casesScreen([
      json({ cases: [], next: null }),
      organizations("Loja da Ana", "Loja da Bia"),
      json({ cases: [supportCase(GOOD_ID)], next: null }),
    ]);
    await filter(root, "Loja da");

    buttons(root, "Escolher Loja da Bia")[0]?.click();
    await flush();

    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toBe("1 atendimento.");
  });

  it("puts the focus on the count line when the chosen store has no case", async () => {
    const { document, root } = await casesScreen([
      json({ cases: [], next: null }),
      organizations("Loja da Ana", "Loja da Bia"),
      json({ cases: [], next: null }),
    ]);
    await filter(root, "Loja da");

    buttons(root, "Escolher Loja da Ana")[0]?.click();
    await flush();

    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toBe("Nenhum atendimento aberto.");
  });

  it("leaves the focus where it was when only one store is found and the screen chooses it", async () => {
    const { document, root } = await casesScreen([
      json({ cases: [], next: null }),
      organizations("Loja da Ana"),
      json({ cases: [supportCase(GOOD_ID)], next: null }),
    ]);
    const button = await filter(root, "Loja da");

    expect(statusLine(root).textContent).toBe("1 atendimento.");
    expect(document.activeElement === button).toBe(true);
    expect(linkTo(root, GOOD_ID)).toBeDefined();
  });
});

describe("focusAdded: a row whose only control is a button", () => {
  it("takes the button of the first row that has a control, a link or a button", () => {
    const document = new FakeDocument();
    const quiet = document.createElement("tr");
    const withButton = document.createElement("tr");
    const button = document.createElement("button");
    withButton.append(button);
    const withLink = document.createElement("tr");
    withLink.append(document.createElement("a"));
    const more = document.createElement("button");
    const said: string[] = [];
    const notice = {
      status: (text: string) => said.push(text),
      success: () => said.push("success"),
    } as unknown as Notice;

    focusAdded({
      added: [quiet, withButton, withLink] as unknown as HTMLElement[],
      moreButton: more as unknown as HTMLElement,
      notice,
      text: "3 linhas.",
    });

    expect(document.activeElement === button).toBe(true);
    expect(said).toEqual(["3 linhas."]);
  });
});
