import { describe, expect, it } from "vitest";
import { MAX_REASON_LENGTH } from "./grant-limits";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
import {
  type Answer,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";
import type {
  RefundWindowView,
  SupportCaseDetail,
  SupportCaseSummary,
} from "./types";

/**
 * The Motivo of the billing actions and of the temporary grant tell a screen reader once when the text goes over the
 * limit, and the billing's error leaves the screen with the first key typed.
 */

const STORE = "org-pro-1";
const CASE_ID = "0199b0b0-0000-7000-8000-00000000000a";
const CANCEL_OPEN = "Cancelar a renovação";
const CANCEL_CONFIRM = "Confirmar o cancelamento da renovação";
const REFUND_LABEL = "Reembolsar R$ 249,00";
const EMOJI = "😀";
const WARNING = `Motivo: passou do limite de ${MAX_REASON_LENGTH} caracteres.`;

const supportCase = (): SupportCaseSummary => ({
  closedAt: null,
  id: CASE_ID,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  organizationName: "Loja do Bruno",
  reason: "Dono pediu reembolso por e-mail",
  status: "open",
});

const billing = (): RefundWindowView => ({
  currentChargeAmount: "249.00",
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
});

const GRANT_CASE: SupportCaseDetail = {
  audit: [],
  case: {
    closedAt: null,
    context: null,
    id: CASE_ID,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu mais variantes por uma semana",
    resolution: null,
    status: "open",
  },
  grants: [],
};

interface Field {
  counter: () => string;
  describedBy: () => string | null;
  type: (text: string) => void;
  warning: () => string;
  writes: () => number;
}

function field(root: FakeElement, inputId: string, counterId: string): Field {
  const control = byId(root, inputId);
  const warningElement = byId(root, counterId).parent?.children.find(
    (element) =>
      element.getAttribute("class") === "sr-only" &&
      element.getAttribute("aria-live") === "polite"
  );
  if (warningElement === undefined) {
    throw new Error(`the field ${inputId} draws no limit warning`);
  }
  const accessor = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(warningElement),
    "textContent"
  );
  let writes = 0;
  Object.defineProperty(warningElement, "textContent", {
    configurable: true,
    get: () => accessor?.get?.call(warningElement) as string,
    set: (text: string) => {
      writes += 1;
      accessor?.set?.call(warningElement, text);
    },
  });
  return {
    counter: () => byId(root, counterId).textContent,
    describedBy: () => control.getAttribute("aria-describedby"),
    type: (text) => {
      control.value = text;
      control.dispatch("input");
    },
    warning: () => warningElement.textContent,
    writes: () => writes,
  };
}

const sectionOf = (root: FakeElement) =>
  allElements(root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;

async function readBilling(answers: Answer[] = []) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja do Bruno" })],
      }),
      json({ error: "unavailable" }, 503),
      json({ cases: [supportCase()], next: null }),
      json(billing()),
      ...answers,
    ],
    json({ ...OWNER, capabilities: [...OWNER.capabilities, "billing:refund"] }),
    undefined,
    screenContext({ environment: "staging" })
  );
  await page.search("Loja");
  buttons(page.root, "Ver loja")[0]?.click();
  await flush();
  const section = sectionOf(page.root);
  buttons(section, "Ver atendimentos abertos desta loja")[0]?.click();
  await flush();
  buttons(section, "Ler a cobrança")[0]?.click();
  await flush();
  return { ...page, section };
}

type Billing = Awaited<ReturnType<typeof readBilling>>;

const BILLING_KINDS = [
  {
    confirm: (page: Billing) => buttons(page.section, CANCEL_CONFIRM)[0],
    name: "cancel",
    open: (page: Billing) => buttons(page.section, CANCEL_OPEN)[0]?.click(),
  },
  {
    confirm: (page: Billing) => buttons(page.section, REFUND_LABEL)[1],
    name: "refund",
    open: (page: Billing) => buttons(page.section, REFUND_LABEL)[0]?.click(),
  },
] as const;

const SCREENS = [
  ...BILLING_KINDS.map((kind) => ({
    name: `Cobrança, ${kind.name}`,
    open: async () => {
      const page = await readBilling();
      kind.open(page);
      return field(page.section, "cobranca-motivo", "cobranca-motivo-contador");
    },
  })),
  {
    name: "Liberação temporária",
    open: async () => {
      const page = await mount(
        [json(GRANT_CASE)],
        json(OWNER),
        () => new Date("2026-10-28T15:07:00.000Z"),
        screenContext({ id: CASE_ID, screen: "caso" })
      );
      buttons(page.root, "Dar uma liberação temporária")[0]?.click();
      await flush();
      return field(page.root, "concessao-motivo", "concessao-contador");
    },
  },
];

describe.each(SCREENS)("$name: o Motivo passa do limite", ({ open }) => {
  const over = MAX_REASON_LENGTH + 1;

  it("avisa uma vez ao passar do limite e não reescreve ao continuar digitando", async () => {
    const f = await open();

    f.type("a".repeat(over));
    expect(f.warning()).toBe(WARNING);
    expect(f.writes()).toBe(1);

    f.type("a".repeat(over + 1));
    f.type("a".repeat(over + 40));
    expect(f.warning()).toBe(WARNING);
    expect(f.writes()).toBe(1);
    expect(f.counter()).toBe(`${over + 40} de ${MAX_REASON_LENGTH} caracteres`);
  });

  it("esvazia o aviso ao voltar ao limite e avisa de novo ao passar outra vez", async () => {
    const f = await open();

    f.type("a".repeat(over));
    f.type("a".repeat(MAX_REASON_LENGTH));
    expect(f.warning()).toBe("");
    expect(f.writes()).toBe(2);

    f.type("a".repeat(over));
    expect(f.warning()).toBe(WARNING);
    expect(f.writes()).toBe(3);
  });

  it("não avisa com o limite exato, com o limite e espaços nas pontas, nem com emojis no limite", async () => {
    const f = await open();

    for (const text of [
      "a".repeat(MAX_REASON_LENGTH),
      ` ${"a".repeat(MAX_REASON_LENGTH)} `,
      EMOJI.repeat(MAX_REASON_LENGTH),
    ]) {
      f.type(text);
      expect(f.warning()).toBe("");
      expect(f.counter()).toBe(
        `${MAX_REASON_LENGTH} de ${MAX_REASON_LENGTH} caracteres`
      );
    }
    expect(f.writes()).toBe(0);
  });

  it("avisa por 301 caracteres e não por 300 com espaços nas pontas", async () => {
    const f = await open();

    f.type(` ${"a".repeat(MAX_REASON_LENGTH)}   `);
    expect(f.warning()).toBe("");

    f.type(`   ${"a".repeat(over)} `);
    expect(f.warning()).toBe(WARNING);
    expect(f.counter()).toBe(`${over} de ${MAX_REASON_LENGTH} caracteres`);
  });
});

describe.each(SCREENS.slice(0, 2))(
  "$name: o aviso fica fora do aria-describedby",
  ({ open }) => {
    it("deixa só o erro, o contador e a dica na descrição do campo", async () => {
      const f = await open();

      expect(f.describedBy()).toBe(
        "cobranca-motivo-erro cobranca-motivo-contador cobranca-motivo-dica"
      );
    });
  }
);

describe.each(BILLING_KINDS)("Cobrança, $name: o erro do Motivo", (kind) => {
  const errorOf = (page: Billing) =>
    byId(page.section, "cobranca-motivo-erro").textContent;
  const invalid = (page: Billing) =>
    byId(page.section, "cobranca-motivo").getAttribute("aria-invalid");
  const type = (page: Billing, text: string) => {
    const input = byId(page.section, "cobranca-motivo");
    input.value = text;
    input.dispatch("input");
  };

  it("sai com a primeira tecla, junto com o aria-invalid", async () => {
    const page = await readBilling();
    kind.open(page);

    kind.confirm(page)?.click();
    await flush();
    expect(errorOf(page)).toBe("Escreva o motivo.");
    expect(invalid(page)).toBe("true");

    type(page, "a");
    expect(errorOf(page)).toBe("");
    expect(invalid(page)).toBeNull();
  });

  it("volta a recusar o texto que ainda está errado ao confirmar", async () => {
    const page = await readBilling();
    kind.open(page);
    type(page, "a".repeat(MAX_REASON_LENGTH + 1));

    kind.confirm(page)?.click();
    await flush();
    expect(errorOf(page)).toBe(
      `O motivo aceita até ${MAX_REASON_LENGTH} caracteres.`
    );
    expect(invalid(page)).toBe("true");

    type(page, "a".repeat(MAX_REASON_LENGTH + 2));
    expect(errorOf(page)).toBe("");
    expect(invalid(page)).toBeNull();

    kind.confirm(page)?.click();
    await flush();
    expect(errorOf(page)).toBe(
      `O motivo aceita até ${MAX_REASON_LENGTH} caracteres.`
    );
    expect(invalid(page)).toBe("true");
    expect(
      page.calls.filter((call) => call.path.includes("/billing/"))
    ).toEqual([]);
  });
});

describe("Cobrança, reembolso aberto com o motivo já preenchido", () => {
  it("mostra o número certo e não avisa", async () => {
    const reason = ` ${"b".repeat(23)} `;
    const page = await readBilling([
      json(
        {
          error: "amount_changed",
          outcomeRecorded: true,
          result: "amount_changed",
        },
        409
      ),
      json({ ...billing(), currentChargeAmount: "199.00" }),
    ]);
    BILLING_KINDS[1].open(page);
    const input = byId(page.section, "cobranca-motivo");
    input.value = reason;
    input.dispatch("input");
    BILLING_KINDS[1].confirm(page)?.click();
    await flush();

    expect(byId(page.section, "cobranca-motivo").value).toBe(reason.trim());
    const f = field(
      page.section,
      "cobranca-motivo",
      "cobranca-motivo-contador"
    );
    expect(f.counter()).toBe(`23 de ${MAX_REASON_LENGTH} caracteres`);
    expect(f.warning()).toBe("");
    expect(f.writes()).toBe(0);
  });
});
