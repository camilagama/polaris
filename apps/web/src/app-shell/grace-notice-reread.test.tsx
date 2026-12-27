// @vitest-environment happy-dom
import { act, cleanup, render, renderHook } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlanNotice,
  PLAN_NOTICE_FOR_MS,
  rememberedPlanNotice,
  rememberPlanNotice,
} from "../subscription/plan-notice";
import { GraceNoticeSlot, usePlanNoticeFacts } from "./grace-notice";

const NOW = new Date("2026-06-10T15:00:00.000Z");
const MINUTE = 60_000;
const readPlan = vi.fn();
const leaving = { signingOut: false };

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../lib/plan-read", () => ({
  planRead: { get: (organizationId: string) => readPlan(organizationId) },
}));
vi.mock("../lib/sign-out", () => ({
  isSigningOut: () => leaving.signingOut,
}));

const plan = (state: "active" | "grace") => ({
  accessEndsAt: state === "grace" ? "2026-06-14T15:00:00.000Z" : null,
  limits: { goals: 1, images: 50, variants: 50 },
  nextCharge: null,
  state,
  usage: { goals: 0, images: 0, variants: 10 },
});

function Shell({ enabled = true }: { enabled?: boolean }): ReactElement {
  const { facts } = usePlanNoticeFacts("org-a", enabled, true);
  return <GraceNoticeSlot facts={facts} onSubscription={false} />;
}

const notice = () => document.querySelector("[data-grace-notice]");
const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  leaving.signingOut = false;
  readPlan.mockReset();
  window.sessionStorage.clear();
  clearPlanNotice();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de carência relê o plano na hora certa", () => {
  it("a leitura guardada vale 5 min: depois ela é refeita e o aviso sai quando o pagamento entrou", async () => {
    rememberPlanNotice("org-a", plan("grace"));
    readPlan.mockResolvedValue(plan("active"));
    render(<Shell />);
    await pass(PLAN_NOTICE_FOR_MS - MINUTE);
    expect(notice()).not.toBeNull();
    expect(readPlan).not.toHaveBeenCalled();
    await pass(MINUTE);
    expect(readPlan).toHaveBeenCalledTimes(1);
    expect(notice()).toBeNull();
  });

  it("depois de falhar, a espera dobra: a segunda falha não é repetida no minuto seguinte", async () => {
    readPlan.mockRejectedValue(new Error("rede"));
    render(<Shell />);
    await pass(0);
    expect(readPlan).toHaveBeenCalledTimes(1);
    await pass(MINUTE);
    expect(readPlan).toHaveBeenCalledTimes(2);
    await pass(MINUTE);
    expect(readPlan).toHaveBeenCalledTimes(2);
    await pass(MINUTE);
    expect(readPlan).toHaveBeenCalledTimes(3);
  });
});

describe("o aviso de carência não mostra nem grava o que não deve", () => {
  it("quem deixa de cuidar da cobrança deixa de ver o aviso, mesmo com a leitura guardada na aba", async () => {
    rememberPlanNotice("org-a", plan("grace"));
    const view = render(<Shell />);
    await pass(0);
    expect(notice()).not.toBeNull();
    view.rerender(<Shell enabled={false} />);
    expect(notice()).toBeNull();
  });

  it("a resposta que chega com a saída em andamento não é gravada", async () => {
    let answer: (value: unknown) => void = () => undefined;
    readPlan.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        })
    );
    render(<Shell />);
    await pass(0);
    expect(readPlan).toHaveBeenCalledTimes(1);
    leaving.signingOut = true;
    answer(plan("grace"));
    await pass(0);
    expect(rememberedPlanNotice("org-a")).toBeNull();
    expect(notice()).toBeNull();
  });
});

describe("o pé do menu não volta a esperar por uma loja já lida", () => {
  it("A → B → A: a volta à primeira loja não segura o pé até a nova resposta", async () => {
    readPlan.mockResolvedValue(plan("active"));
    const view = renderHook(
      ({ store }) => usePlanNoticeFacts(store, true, true),
      { initialProps: { store: "org-a" } }
    );
    await pass(0);
    view.rerender({ store: "org-b" });
    await pass(0);
    readPlan.mockImplementation(() => new Promise(() => undefined));
    view.rerender({ store: "org-a" });
    expect(view.result.current).toEqual({ facts: null, pending: false });
  });
});
