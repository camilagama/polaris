// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LimitHelp, useLimitHelp } from "./limit-help";
import { LIMIT_ASK_OWNER } from "./limit-help-model";

const session = { role: "owner" };
const readPlan = vi.fn();

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { role: session.role },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
  },
}));

const FREE_PLAN = {
  limits: { goals: 1, images: 50, variants: 50 },
  state: "free",
  usage: { goals: 1, images: 50, variants: 50 },
};
const VARIANTS_USAGE = "Você usa 50 de 50 variantes no plano Free.";
const GOALS_USAGE = "Você usa 1 de 1 meta em andamento no plano Free.";
const PRO_LINK = { name: "Conhecer o Pro" };

function Screen({ shown = true }: { shown?: boolean }) {
  const limit = useLimitHelp();
  const { show } = limit;
  const variants = useCallback(() => show("variants"), [show]);
  const goals = useCallback(() => show("goals"), [show]);
  return (
    <>
      <button onClick={variants} type="button">
        recusa de variantes
      </button>
      <button onClick={goals} type="button">
        recusa de metas
      </button>
      <button onClick={limit.clear} type="button">
        limpar
      </button>
      <div data-testid="ajuda">
        <LimitHelp help={limit.help} pending={limit.pending} shown={shown} />
      </div>
    </>
  );
}

const press = (name: string) => fireEvent.click(screen.getByText(name));
const help = () => screen.getByTestId("ajuda");
/** The room held for "Conhecer o Pro" while the plan is read: an empty box, unseen by the screen reader. */
const heldRoom = () => help().querySelector('[aria-hidden="true"]');

const flush = () =>
  act(async () => {
    for (let tick = 0; tick < 6; tick += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each microtask turn must finish before the next
      await Promise.resolve();
    }
  });

/** Each read waits until the test answers it. */
function answersByHand() {
  const answers: Array<(plan: unknown) => void> = [];
  readPlan.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      })
  );
  return async (index: number) => {
    answers[index]?.(FREE_PLAN);
    await flush();
  };
}

beforeEach(() => {
  session.role = "owner";
  readPlan.mockReset();
  readPlan.mockResolvedValue(FREE_PLAN);
});

afterEach(cleanup);

describe("a ajuda que acompanha uma recusa por limite", () => {
  it("quem não é dono lê o caminho até o dono na hora, sem leitura do plano nem vão", () => {
    session.role = "operator";
    render(<Screen />);
    press("recusa de variantes");
    expect(help().textContent).toBe(LIMIT_ASK_OWNER);
    expect(heldRoom()).toBeNull();
    expect(readPlan).not.toHaveBeenCalled();
  });

  it("enquanto o plano do dono é lido, o lugar do link fica guardado; lido o plano, entra a ajuda", async () => {
    const answer = answersByHand();
    render(<Screen />);
    press("recusa de variantes");
    expect(heldRoom()).not.toBeNull();
    await answer(0);
    expect(heldRoom()).toBeNull();
    expect(screen.getByText(VARIANTS_USAGE)).toBeTruthy();
    expect(screen.getByRole("link", PRO_LINK)).toBeTruthy();
  });

  it("a resposta atrasada da recusa anterior não troca os números da última", async () => {
    const answer = answersByHand();
    render(<Screen />);
    press("recusa de variantes");
    press("recusa de metas");
    await answer(1);
    await answer(0);
    expect(screen.getByText(GOALS_USAGE)).toBeTruthy();
    expect(screen.queryByText(VARIANTS_USAGE)).toBeNull();
  });

  it("a resposta da recusa anterior não solta o lugar enquanto a última ainda é lida", async () => {
    const answer = answersByHand();
    render(<Screen />);
    press("recusa de variantes");
    press("recusa de metas");
    await answer(0);
    expect(heldRoom()).not.toBeNull();
  });

  it("limpar tira a ajuda que estava na tela", async () => {
    render(<Screen />);
    press("recusa de variantes");
    await flush();
    expect(screen.getByRole("link", PRO_LINK)).toBeTruthy();
    press("limpar");
    expect(help().textContent).toBe("");
  });

  it("limpar durante a leitura solta o lugar, e a resposta que chega depois não traz a ajuda de volta", async () => {
    const answer = answersByHand();
    render(<Screen />);
    press("recusa de variantes");
    press("limpar");
    expect(heldRoom()).toBeNull();
    await answer(0);
    expect(help().textContent).toBe("");
  });

  it("com outro aviso na tela no lugar do limite, não há lugar guardado nem link", async () => {
    const answer = answersByHand();
    render(<Screen shown={false} />);
    press("recusa de variantes");
    expect(heldRoom()).toBeNull();
    await answer(0);
    expect(screen.queryByRole("link", PRO_LINK)).toBeNull();
    expect(help().textContent).toBe("");
  });
});
