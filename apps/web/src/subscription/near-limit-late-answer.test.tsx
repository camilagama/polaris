// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planRead } from "../lib/plan-read";
import { NearLimitNotice, useNearLimit } from "./limit-help";
import { clearPlanNotice } from "./plan-notice";

const session = { organizationId: "org-a" };
const readPlan = vi.fn();

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { role: "owner" },
    organizationId: session.organizationId,
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
  },
}));

const planWith = (variants: number) => ({
  accessEndsAt: null,
  limits: { goals: 1, images: 50, variants: 50 },
  nextCharge: null,
  state: "free",
  usage: { goals: 0, images: 0, variants },
});

const PRO_LINK = { name: "Conhecer o Pro" };

const flush = () =>
  act(async () => {
    for (let tick = 0; tick < 6; tick += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each microtask turn must finish before the next
      await Promise.resolve();
    }
  });

function Screen({ version = 0 }: { version?: number }) {
  return (
    <main id="conteudo" tabIndex={-1}>
      <NearLimitNotice view={useNearLimit("variants", version)} />
    </main>
  );
}

const line = () =>
  document.querySelector("[data-near-limit]")?.textContent ?? null;

beforeEach(() => {
  session.organizationId = "org-a";
  readPlan.mockReset();
  planRead.clear();
  clearPlanNotice();
});

afterEach(() => {
  cleanup();
  clearPlanNotice();
});

describe("o aviso de limite perto quando a leitura chega fora de hora", () => {
  it("a leitura velha que falha depois da nova não tira o aviso com o número novo", async () => {
    let failOld: (error: unknown) => void = () => undefined;
    readPlan.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failOld = reject;
      })
    );
    readPlan.mockResolvedValueOnce(planWith(48));
    const view = render(<Screen />);
    view.rerender(<Screen version={1} />);
    await flush();
    expect(line()).toContain("Você usa 48 de 50 variantes");
    failOld(Object.assign(new Error("recusada"), { code: "FORBIDDEN" }));
    await flush();
    expect(line()).toContain("Você usa 48 de 50 variantes");
  });

  it("ao trocar de loja, o número da outra não aparece enquanto a leitura da nova não chega", async () => {
    readPlan.mockResolvedValueOnce(planWith(47));
    readPlan.mockReturnValueOnce(new Promise(() => undefined));
    const view = render(<Screen />);
    await flush();
    expect(line()).toContain("Você usa 47 de 50 variantes");
    session.organizationId = "org-b";
    view.rerender(<Screen />);
    await flush();
    expect(line()).toBeNull();
  });

  it("a janela que perde o foco não solta o link: quando o aviso sai depois, o foco vai a #conteudo", async () => {
    readPlan.mockResolvedValueOnce(planWith(47));
    readPlan.mockResolvedValueOnce(planWith(10));
    const view = render(<Screen />);
    await flush();
    const link = screen.getByRole("link", PRO_LINK);
    act(() => link.focus());
    fireEvent.blur(link);
    view.rerender(<Screen version={1} />);
    await flush();
    expect(screen.queryByRole("link", PRO_LINK)).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("conteudo"));
  });
});
