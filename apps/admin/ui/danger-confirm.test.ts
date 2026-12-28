import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
import { fakeImaging } from "./test-imaging";
import {
  type Answer,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const PICTURE = "0199a0a0-0000-7000-8000-00000000000a";

const detail: SupportCaseDetail = {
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
    reason: "Dono pediu ajuda",
    resolution: null,
    status: "open",
  },
  grants: [],
};

async function openCase(status: string, answers: Answer[] = []) {
  return await mount(
    [json(detail), json(diagnostics({ id: STORE, status })), ...answers],
    json({
      ...OWNER,
      capabilities: [...OWNER.capabilities, "organization:suspend"],
    }),
    undefined,
    screenContext({ id: CASE, screen: "caso" })
  );
}

const button = (root: FakeElement, text: string): FakeElement => {
  const [found] = buttons(root, text);
  if (found === undefined) {
    throw new Error(`no button "${text}"`);
  }
  return found;
};

const click = async (root: FakeElement, text: string) => {
  button(root, text).click();
  await flush();
};

const classOf = (root: FakeElement, text: string) =>
  button(root, text).getAttribute("class");

const dangerous = (root: FakeElement) =>
  allElements(root)
    .filter((element) => element.getAttribute("class") === "destructive")
    .map((element) => element.textContent);

/** The buttons beside `first`, in the order Tab takes them. */
const rowOf = (root: FakeElement, first: string) =>
  button(root, first).parent?.children.map((child) => child.textContent);

describe("suspending a store", () => {
  const CONFIRM = "Confirmar suspensão da loja";

  it("has the danger colour on the confirmation only, not on the opener nor on Voltar", async () => {
    const { document, root } = await openCase("active");
    expect(classOf(root, "Suspender a loja")).toBeNull();
    expect(dangerous(root)).toEqual([]);

    await click(root, "Suspender a loja");

    expect(dangerous(root)).toEqual([CONFIRM]);
    expect(classOf(root, "Voltar")).toBe("secondary");
    expect(rowOf(root, CONFIRM)).toEqual([CONFIRM, "Voltar"]);
    expect(document.activeElement?.textContent).toBe(
      "Revise antes de suspender"
    );
  });

  it("keeps the class while the command is on its way", async () => {
    const { root } = await openCase("active", [
      () => new Promise<Response>(() => undefined),
    ]);
    await click(root, "Suspender a loja");

    await click(root, CONFIRM);

    expect(button(root, CONFIRM).getAttribute("aria-disabled")).toBe("true");
    expect(classOf(root, CONFIRM)).toBe("destructive");
  });

  it("leaves reactivating, which gives the store back, as it was", async () => {
    const { root } = await openCase("suspended");
    expect(classOf(root, "Reativar a loja")).toBeNull();

    await click(root, "Reativar a loja");

    expect(classOf(root, "Confirmar reativação da loja")).toBeNull();
    expect(classOf(root, "Voltar")).toBe("secondary");
    expect(dangerous(root)).toEqual([]);
  });
});

describe("closing a support case", () => {
  const CONFIRM = "Confirmar o fechamento do atendimento";

  it("has the danger colour on the confirmation only, through the three steps", async () => {
    const { document, root } = await openCase("active");
    expect(classOf(root, "Fechar atendimento")).toBe("secondary");

    await click(root, "Fechar atendimento");
    expect(classOf(root, "Revisar o fechamento")).toBeNull();
    expect(dangerous(root)).toEqual([]);

    byId(root, "resolucao").value = "Aviso religado.";
    await click(root, "Revisar o fechamento");

    expect(dangerous(root)).toEqual([CONFIRM]);
    expect(classOf(root, "Voltar")).toBe("secondary");
    expect(rowOf(root, CONFIRM)).toEqual([
      CONFIRM,
      "Voltar",
      "Recarregar o atendimento",
    ]);
    expect(document.activeElement?.textContent).toBe("Revise antes de fechar");
  });
});

describe("removing a picture of the entry screen", () => {
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", fakeImaging().createImageBitmap);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has the danger colour on the confirmation only, not on Remover of the list nor on Voltar", async () => {
    const { document, root } = await mount(
      [
        json({
          images: [
            {
              createdAt: "2026-12-21T02:00:00.000Z",
              focus: "center",
              id: PICTURE,
              position: 0,
            },
          ],
          limit: 3,
          published: true,
          version: 4,
        }),
        () => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))),
      ],
      json({
        ...OWNER,
        capabilities: ["platform:read", "platform_content:manage"],
      }),
      undefined,
      screenContext({ screen: "imagens" })
    );
    await flush();
    expect(dangerous(root)).toEqual([]);

    await click(root, "Remover");

    expect(dangerous(root)).toEqual(["Remover imagem"]);
    expect(classOf(root, "Remover")).toBe("secondary");
    expect(classOf(root, "Voltar")).toBe("secondary");
    expect(rowOf(root, "Remover imagem")).toEqual(["Remover imagem", "Voltar"]);
    expect(document.activeElement?.textContent).toBe("Remover a imagem 1?");
  });
});
