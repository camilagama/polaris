import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  CASE_GONE,
  IN_PROGRESS,
  REREAD_BUTTON,
  RESULT_TEXT,
  UNKNOWN_OUTCOME,
  WAITING_ANSWER,
  WRITE_MAY_HAVE_HAPPENED,
} from "./refund-words";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  summary,
} from "./test-page";
import type { RefundWindowView, SupportCaseSummary } from "./types";

/**
 * A command of the billing and the choice of another store: an answer is said with its store's name, the store that
 * comes back waits for its own command, and a request with no certain answer keeps its command ID.
 */

const STORE_A = "org-pro-1";
const STORE_B = "org-pro-2";
const CASE_A = "0199b0b0-0000-7000-8000-00000000000a";
const CASE_B = "0199b0b0-0000-7000-8000-00000000000b";
const OTHER_CASE_A = "0199b0b0-0000-7000-8000-00000000000c";
const READ = "Ler a cobrança";
const CANCEL = "Cancelar a renovação";
const CANCEL_CONFIRM = "Confirmar o cancelamento da renovação";
const REFUND = "Reembolsar R$ 249,00";
const REASON = "Pedido do dono";
const DONE = RESULT_TEXT.cancelled({ accessUntil: null, amount: "" });

const cases = (organizationId: string, ...ids: string[]) => {
  const listed = ids.map(
    (id): SupportCaseSummary => ({
      closedAt: null,
      id,
      kind: "support",
      openedAt: "2026-10-28T13:05:00.000Z",
      organizationId,
      organizationName: "Loja",
      reason: "Dono pediu o cancelamento por e-mail",
      status: "open",
    })
  );
  return json({ cases: listed, next: null });
};

const billing = (amount = "249.00") =>
  json({
    currentChargeAmount: amount,
    firstChargeAmount: "249.00",
    firstChargeAt: "2026-10-24T18:30:00.000Z",
    method: "card",
    now: "2026-10-28T15:07:12.000Z",
    refundable: true,
    refundRequestedAt: null,
    refundsHere: true,
    renewal: {
      accessUntil: null,
      renewsOn: "2026-11-24",
      resubscribeFrom: null,
      status: "renewing",
    },
    request: null,
    state: "active",
    window: { open: true, until: "2026-11-02T02:59:59.000Z" },
  } satisfies RefundWindowView);

const commandAnswer = (result: string, status = 200) =>
  json({ outcomeRecorded: true, result }, status);
const unknown = () => commandAnswer("provider_unavailable", 503);
const inProgress = () => commandAnswer("command_in_progress", 409);
const cancelled = () => commandAnswer("cancelled");
const limited = () => json({ error: "rate_limited" }, 429);
const unavailable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

/** What the page asks when store A or B is chosen, its cases listed and its billing read. */
const visitA = (amount?: string): Answer[] => [
  unavailable(),
  cases(STORE_A, CASE_A),
  billing(amount),
];
const visitB = (): Answer[] => [
  unavailable(),
  cases(STORE_B, CASE_B),
  billing(),
];

async function open(answers: Answer[]) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [
          summary({ id: STORE_A, name: "Loja do Bruno" }),
          summary({ id: STORE_B, name: "Loja da Carla" }),
        ],
      }),
      ...answers,
    ],
    json({
      ...OWNER,
      capabilities: [...OWNER.capabilities, "billing:refund"],
    })
  );
  await page.search("Loja");
  const section = allElements(page.root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;
  const click = async (text: string, index = 0) => {
    const target = buttons(section, text)[index];
    if (target === undefined) {
      throw new Error(`no button ${text} at ${index}`);
    }
    target.click();
    await flush();
  };
  const choose = async (index: number) => {
    buttons(page.root, "Ver loja")[index]?.click();
    await flush();
  };
  const visit = async (index: number) => {
    await choose(index);
    await click("Ver atendimentos abertos desta loja");
    await click(READ);
  };
  const review = async (label: string, reason = REASON) => {
    await click(label);
    const field = byId(section, "cobranca-motivo");
    field.value = reason;
    field.dispatch("input");
  };
  const cancel = async (reason = REASON) => {
    await review(CANCEL, reason);
    await click(CANCEL_CONFIRM);
  };
  const refund = async (label = REFUND, reason = REASON) => {
    await review(label, reason);
    await click(label, 1);
  };
  const commands = () =>
    page.calls.filter((call) => call.path.includes("/billing/"));
  const idOf = (call: Call | undefined) =>
    (JSON.parse(String(call?.init.body)) as { commandId: string }).commandId;
  const ids = () => commands().map(idOf);
  const offOf = (label: string) =>
    buttons(section, label)[0]?.getAttribute("aria-disabled");
  const alertText = () => alertOf(section)?.textContent;
  return {
    ...page,
    alertText,
    cancel,
    choose,
    click,
    commands,
    ids,
    offOf,
    refund,
    review,
    section,
    visit,
  };
}

describe("an answer that leaves the command open, after another store was chosen", () => {
  for (const [name, late, said] of [
    ["unknown", unknown, UNKNOWN_OUTCOME],
    ["command_in_progress", inProgress, IN_PROGRESS],
    ["a lost answer", unavailable, WRITE_MAY_HAVE_HAPPENED],
    ["a refusal", () => json({ error: "not_found" }, 404), CASE_GONE],
    [
      "a refused session",
      () => json({ error: "forbidden" }, 403),
      PROBLEM_TEXT.forbidden,
    ],
  ] as const) {
    it(`says ${name} with the name of its store and leaves the other one's buttons alone`, async () => {
      const held = pending();
      const page = await open([...visitA(), held.answer, ...visitB()]);
      await page.visit(0);
      await page.cancel();
      await page.visit(1);
      await page.review(CANCEL);
      const field = byId(page.section, "cobranca-motivo");
      field.focus();

      held.release(late());
      await flush();

      expect(page.alertText()).toBe(`Loja Loja do Bruno: ${said}`);
      expect(page.document.activeElement).toBe(field);
      expect(page.offOf(CANCEL)).toBeNull();
      expect(page.offOf(READ)).toBe("false");
      expect(buttons(page.section, REREAD_BUTTON)).toHaveLength(0);
    });
  }
});

describe("back to the store whose command is still on its way", () => {
  it("keeps its billing actions off, says why, and turns them on with the answer", async () => {
    const held = pending();
    const page = await open([
      ...visitA(),
      held.answer,
      ...visitB(),
      ...visitA(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);

    for (const label of [CANCEL, REFUND]) {
      const [button] = buttons(page.section, label);
      expect(button?.getAttribute("aria-disabled")).toBe("true");
      expect(button?.getAttribute("aria-describedby")).toBe(
        "cobranca-aguardando"
      );
      button?.click();
    }
    await flush();
    expect(visibleText(page.section)).toContain(WAITING_ANSWER);
    expect(visibleText(page.section)).not.toContain("Revise antes de");
    expect(page.commands()).toHaveLength(1);

    held.release(unknown());
    await flush();

    expect(page.alertText()).toBe(`Loja Loja do Bruno: ${UNKNOWN_OUTCOME}`);
    expect(page.offOf(CANCEL)).toBeNull();
    expect(page.offOf(REFUND)).toBeNull();
    expect(visibleText(page.section)).not.toContain(WAITING_ANSWER);
  });

  it("takes the charge read before the answer off the page when the answer closes the command", async () => {
    const held = pending();
    const page = await open([
      ...visitA(),
      held.answer,
      ...visitB(),
      ...visitA(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);

    held.release(cancelled());
    await flush();

    expect(page.alertText()).toBe(`Loja Loja do Bruno: ${DONE}`);
    expect(buttons(page.section, CANCEL)).toHaveLength(0);
    expect(buttons(page.section, READ)).toHaveLength(1);
  });

  it("does not hold the other store", async () => {
    const held = pending();
    const page = await open([...visitA(), held.answer, ...visitB()]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);

    expect(page.offOf(CANCEL)).toBeNull();
    expect(page.offOf(REFUND)).toBeNull();
    expect(visibleText(page.section)).not.toContain(WAITING_ANSWER);
  });
});

describe("an answer that arrives while a read is on its way", () => {
  for (const [name, late, said] of [
    ["closes the command", cancelled, DONE],
    ["leaves the command open", unknown, UNKNOWN_OUTCOME],
  ] as const) {
    it(`stays on the screen after the other store's read, when it ${name}`, async () => {
      const command = pending();
      const readB = pending();
      const page = await open([
        ...visitA(),
        command.answer,
        unavailable(),
        cases(STORE_B, CASE_B),
        readB.answer,
      ]);
      await page.visit(0);
      await page.cancel();
      await page.visit(1);

      command.release(late());
      await flush();
      readB.release(billing());
      await flush();

      expect(page.alertText()).toBe(`Loja Loja do Bruno: ${said}`);
      expect(page.offOf(CANCEL)).toBeNull();
    });
  }

  it("drops the read of its own store asked before the answer that closes the command", async () => {
    const command = pending();
    const readA = pending();
    const page = await open([
      ...visitA(),
      command.answer,
      ...visitB(),
      unavailable(),
      cases(STORE_A, CASE_A),
      readA.answer,
      billing(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);

    command.release(cancelled());
    await flush();
    readA.release(billing());
    await flush();

    expect(page.alertText()).toBe(`Loja Loja do Bruno: ${DONE}`);
    expect(buttons(page.section, CANCEL)).toHaveLength(0);
    expect(page.offOf(READ)).toBe("false");
    await page.click(READ);
    expect(page.offOf(CANCEL)).toBeNull();
    expect(page.alertText()).toBeUndefined();
  });

  it("keeps the read of its own store when the answer leaves the command open", async () => {
    const command = pending();
    const readA = pending();
    const page = await open([
      ...visitA(),
      command.answer,
      ...visitB(),
      unavailable(),
      cases(STORE_A, CASE_A),
      readA.answer,
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);

    command.release(unknown());
    await flush();
    readA.release(billing());
    await flush();

    expect(page.alertText()).toBe(`Loja Loja do Bruno: ${UNKNOWN_OUTCOME}`);
    expect(page.offOf(CANCEL)).toBeNull();
  });

  it("does not take the focus from the confirmation just opened", async () => {
    const command = pending();
    const page = await open([...visitA(), command.answer, ...visitB()]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.click(CANCEL);
    const heading = byId(page.section, "cobranca-revisao");

    command.release(unknown());
    await flush();

    expect(page.document.activeElement).toBe(heading);
  });

  it("is gone when another store is chosen", async () => {
    const command = pending();
    const page = await open([
      ...visitA(),
      command.answer,
      ...visitB(),
      unavailable(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    command.release(unknown());
    await flush();

    await page.choose(0);

    expect(page.alertText()).toBeUndefined();
  });
});

describe("an answer of the store left behind and a command of the one on the screen", () => {
  for (const [name, late, said] of [
    ["leaves the command open", unknown, UNKNOWN_OUTCOME],
  ] as const) {
    it(`keeps it through the read that follows that command, until the operator reads, when it ${name}`, async () => {
      const commandA = pending();
      const commandB = pending();
      const page = await open([
        ...visitA(),
        commandA.answer,
        ...visitB(),
        commandB.answer,
        billing(),
        billing(),
      ]);
      await page.visit(0);
      await page.cancel();
      await page.visit(1);
      await page.cancel();
      commandA.release(late());
      await flush();

      commandB.release(cancelled());
      await flush();

      expect(page.commands()).toHaveLength(2);
      expect(visibleText(page.section)).toContain(DONE);
      expect(page.alertText()).toBe(`Loja Loja do Bruno: ${said}`);

      await page.click(READ);
      expect(page.alertText()).toBeUndefined();
    });
  }
});

describe("the button that reads again, under an answer with no certain outcome", () => {
  it("takes the line of the store left behind off the page, as any read the operator asks", async () => {
    const commandA = pending();
    const page = await open([
      ...visitA(),
      commandA.answer,
      ...visitB(),
      unknown(),
      billing(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    commandA.release(unknown());
    await flush();
    await page.cancel();
    expect(visibleText(page.section)).toContain("Loja Loja do Bruno:");

    await page.click(REREAD_BUTTON);
    expect(visibleText(page.section)).not.toContain("Loja Loja do Bruno:");
  });
});

describe("the command ID of a request with no certain answer", () => {
  it("is the same after leaving the store and coming back", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      ...visitB(),
      ...visitA(),
      unknown(),
      ...visitB(),
      ...visitA(),
      unavailable(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();

    const [first, second, third] = page.ids();
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it("is the same when the answer was lost while the other store was on the screen", async () => {
    const held = pending();
    const page = await open([
      ...visitA(),
      held.answer,
      ...visitB(),
      ...visitA(),
      unknown(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    held.release(unavailable());
    await flush();
    await page.visit(0);
    await page.cancel();

    const [first, second] = page.ids();
    expect(second).toBe(first);
  });

  it("is the same when the confirmation is opened again after the other one", async () => {
    const page = await open([...visitA(), unknown(), unknown(), unknown()]);
    await page.visit(0);
    await page.cancel();
    await page.refund();
    await page.cancel();

    const [first, other, again] = page.ids();
    expect(other).not.toBe(first);
    expect(again).toBe(first);
  });

  it("is never used for another reason, amount or store", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      ...visitB(),
      unknown(),
      ...visitA("199.00"),
      unknown(),
      unknown(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.refund();
    await page.visit(0);
    await page.refund("Reembolsar R$ 199,00");
    await page.refund("Reembolsar R$ 199,00", "Outro motivo");

    expect(new Set(page.ids()).size).toBe(4);
  });

  it("is not shared by two cases of the same store", async () => {
    const visitBothCases = (): Answer[] => [
      unavailable(),
      cases(STORE_A, CASE_A, OTHER_CASE_A),
      billing(),
    ];
    const page = await open([
      ...visitBothCases(),
      unknown(),
      ...visitB(),
      ...visitBothCases(),
      unknown(),
      ...visitB(),
      ...visitBothCases(),
      unknown(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.choose(0);
    await page.click("Ver atendimentos abertos desta loja");
    await page.click(READ, 1);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();

    expect(page.commands().map((call) => call.path)).toEqual([
      `/api/support-cases/${CASE_A}/billing/refund`,
      `/api/support-cases/${OTHER_CASE_A}/billing/refund`,
      `/api/support-cases/${CASE_A}/billing/refund`,
    ]);
    const [first, otherCase, again] = page.ids();
    expect(otherCase).not.toBe(first);
    expect(again).toBe(first);
  });

  it("is forgotten by the answer that closes the command", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      ...visitB(),
      ...visitA(),
      cancelled(),
      billing(),
      unknown(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);
    await page.cancel();
    await page.cancel();

    const [first, second, third] = page.ids();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("is forgotten when the answer that closes the command arrives for the store left behind", async () => {
    const held = pending();
    const page = await open([
      ...visitA(),
      held.answer,
      ...visitB(),
      ...visitA(),
      unknown(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    held.release(cancelled());
    await flush();
    await page.visit(0);
    await page.cancel();

    const [first, second] = page.ids();
    expect(second).not.toBe(first);
  });

  it("is kept by a refusal of the repeat, since the first send may have run", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      ...visitB(),
      ...visitA(),
      limited(),
      ...visitB(),
      ...visitA(),
      unknown(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();

    expect(new Set(page.ids()).size).toBe(1);
  });

  it("is kept by a refusal that follows command_in_progress", async () => {
    const page = await open([...visitA(), inProgress(), limited(), unknown()]);
    await page.visit(0);
    await page.refund();
    await page.click(REFUND, 1);
    await page.click(REFUND, 1);

    const [first, second, third] = page.ids();
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it("is dropped by a refusal of the first send, which did not run", async () => {
    const page = await open([
      ...visitA(),
      limited(),
      ...visitB(),
      ...visitA(),
      unknown(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.visit(1);
    await page.visit(0);
    await page.refund();

    const [first, second] = page.ids();
    expect(second).not.toBe(first);
  });
});

describe("reading the billing again", () => {
  it("starts another command from the button under the uncertain answer", async () => {
    const page = await open([...visitA(), unknown(), billing(), unknown()]);
    await page.visit(0);
    await page.cancel();
    await page.click(REREAD_BUTTON);
    await page.cancel();

    const [first, second] = page.ids();
    expect(second).not.toBe(first);
  });

  it("forgets every command of the store from the button under the uncertain answer", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      unknown(),
      billing(),
      unknown(),
    ]);
    await page.visit(0);
    await page.refund();
    await page.cancel();
    await page.click(REREAD_BUTTON);
    await page.refund();

    const [first, , third] = page.ids();
    expect(third).not.toBe(first);
  });

  it("starts another command from the case's read button, once the store is on the screen", async () => {
    const page = await open([
      ...visitA(),
      unknown(),
      ...visitB(),
      ...visitA(),
      billing(),
      unknown(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);
    await page.click(READ);
    await page.cancel();

    const [first, second] = page.ids();
    expect(second).not.toBe(first);
  });

  it("does not forget the command that is still on its way", async () => {
    const held = pending();
    const page = await open([
      ...visitA(),
      held.answer,
      ...visitB(),
      ...visitA(),
      billing(),
      unknown(),
    ]);
    await page.visit(0);
    await page.cancel();
    await page.visit(1);
    await page.visit(0);
    await page.click(READ);
    expect(page.offOf(CANCEL)).toBe("true");
    held.release(unknown());
    await flush();
    await page.cancel();

    const [first, second] = page.ids();
    expect(second).toBe(first);
  });
});
