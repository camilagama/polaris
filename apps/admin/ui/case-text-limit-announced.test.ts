import { describe, expect, it } from "vitest";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
import { json, mount, OWNER, screenContext, summary } from "./test-page";
import type { SupportCaseDetail } from "./types";

/**
 * Motivo (Novo atendimento) and Resolução (Fechar atendimento) tell a screen reader once when the text goes over the
 * limit, the way the text fields of the privacy forms do, and say nothing when it comes back or stays within.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const EMOJI = "😀";
const LIMIT = 500;

const OPEN_CASE: SupportCaseDetail = {
  audit: [],
  case: {
    closedAt: null,
    context: null,
    id: CASE,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda com o estoque",
    resolution: null,
    status: "open",
  },
  grants: [],
};

interface Field {
  counter: () => string;
  describedBy: () => string | null;
  root: FakeElement;
  type: (text: string) => void;
  warning: () => string;
  writes: () => number;
}

function field(root: FakeElement, id: string, name: string): Field {
  const control = byId(root, id);
  const warningElement = allElements(root).find(
    (element) =>
      element.getAttribute("class") === "sr-only" &&
      element.getAttribute("aria-live") === "polite"
  );
  if (warningElement === undefined) {
    throw new Error(`the field ${name} draws no limit warning`);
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
    counter: () => byId(root, `${id}-contador`).textContent,
    describedBy: () => control.getAttribute("aria-describedby"),
    root,
    type: (text) => {
      control.value = text;
      control.dispatch("input");
    },
    warning: () => warningElement.textContent,
    writes: () => writes,
  };
}

async function motivo(): Promise<Field> {
  const { root } = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja da Ana" })],
      }),
    ],
    undefined,
    undefined,
    screenContext({ screen: "caso-novo", store: STORE })
  );
  return field(root, "motivo", "Motivo");
}

async function resolucao(): Promise<Field> {
  const { root } = await mount(
    [json(OPEN_CASE)],
    undefined,
    undefined,
    screenContext({ id: CASE, screen: "caso" })
  );
  buttons(root, "Fechar atendimento")[0]?.click();
  return field(root, "resolucao", "Resolução");
}

const FIELDS = [
  { name: "Motivo", open: motivo },
  { name: "Resolução", open: resolucao },
] as const;

describe.each(FIELDS)("$name passa do limite", ({ name, open }) => {
  const warning = `${name}: passou do limite de ${LIMIT} caracteres.`;

  it("avisa uma vez ao passar do limite e não reescreve ao continuar digitando", async () => {
    const f = await open();

    f.type("a".repeat(LIMIT + 1));
    expect(f.warning()).toBe(warning);
    expect(f.writes()).toBe(1);

    f.type("a".repeat(LIMIT + 2));
    f.type("a".repeat(LIMIT + 40));
    expect(f.warning()).toBe(warning);
    expect(f.writes()).toBe(1);
    expect(f.counter()).toBe(`${LIMIT + 40} de ${LIMIT} caracteres`);
  });

  it("esvazia o aviso ao voltar ao limite e avisa de novo ao passar outra vez", async () => {
    const f = await open();

    f.type("a".repeat(LIMIT + 1));
    f.type("a".repeat(LIMIT));
    expect(f.warning()).toBe("");
    expect(f.writes()).toBe(2);

    f.type("a".repeat(LIMIT + 1));
    expect(f.warning()).toBe(warning);
    expect(f.writes()).toBe(3);
  });

  it("não avisa com exatamente 500 caracteres, 500 e um espaço no fim, nem 500 emojis", async () => {
    const f = await open();

    for (const text of [
      "a".repeat(LIMIT),
      `${"a".repeat(LIMIT)} `,
      EMOJI.repeat(LIMIT),
    ]) {
      f.type(text);
      expect(f.warning()).toBe("");
      expect(f.counter()).toBe(`${LIMIT} de ${LIMIT} caracteres`);
    }
    expect(f.writes()).toBe(0);
  });

  it("deixa o aviso fora do aria-describedby do campo", async () => {
    const f = await open();

    const id = name === "Motivo" ? "motivo" : "resolucao";
    expect(f.describedBy()).toBe(`${id}-erro ${id}-contador ${id}-dica`);
  });
});

describe("Resolução, de volta da revisão", () => {
  it("mantém o texto e o contador e não repete o aviso", async () => {
    const f = await resolucao();
    const text = "a".repeat(LIMIT - 1);

    f.type(text);
    buttons(f.root, "Revisar o fechamento")[0]?.click();
    buttons(f.root, "Voltar")[0]?.click();

    expect(byId(f.root, "resolucao").value).toBe(text);
    expect(f.counter()).toBe(`${LIMIT - 1} de ${LIMIT} caracteres`);
    expect(f.warning()).toBe("");
    expect(f.writes()).toBe(0);
  });

  it("depois de passar do limite e voltar a ele, a volta da revisão não escreve no aviso", async () => {
    const f = await resolucao();
    const text = "a".repeat(LIMIT);

    f.type("a".repeat(LIMIT + 1));
    f.type(text);
    expect(f.writes()).toBe(2);

    buttons(f.root, "Revisar o fechamento")[0]?.click();
    expect(buttons(f.root, "Voltar")).toHaveLength(1);
    buttons(f.root, "Voltar")[0]?.click();
    expect(buttons(f.root, "Revisar o fechamento")).toHaveLength(1);

    expect(byId(f.root, "resolucao").value).toBe(text);
    expect(f.counter()).toBe(`${LIMIT} de ${LIMIT} caracteres`);
    expect(f.warning()).toBe("");
    expect(f.writes()).toBe(2);
  });

  it("depois de Cancelar e Fechar atendimento de novo, o aviso segue com a frase e não é reescrito", async () => {
    const f = await resolucao();
    const warning = `Resolução: passou do limite de ${LIMIT} caracteres.`;

    f.type("a".repeat(LIMIT + 1));
    expect(f.warning()).toBe(warning);
    expect(f.writes()).toBe(1);

    expect(buttons(f.root, "Cancelar")).toHaveLength(1);
    buttons(f.root, "Cancelar")[0]?.click();
    expect(buttons(f.root, "Revisar o fechamento")).toHaveLength(0);
    expect(buttons(f.root, "Fechar atendimento")).toHaveLength(1);
    buttons(f.root, "Fechar atendimento")[0]?.click();
    expect(buttons(f.root, "Revisar o fechamento")).toHaveLength(1);

    expect(byId(f.root, "resolucao").value).toBe("a".repeat(LIMIT + 1));
    expect(f.warning()).toBe(warning);
    expect(f.writes()).toBe(1);
    expect(f.counter()).toBe(`${LIMIT + 1} de ${LIMIT} caracteres`);
  });
});
