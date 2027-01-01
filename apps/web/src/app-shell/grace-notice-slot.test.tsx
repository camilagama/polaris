// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanNoticeFacts } from "../subscription/plan-notice";
import { GraceNoticeSlot } from "./grace-notice";

const NOW = new Date("2026-06-10T15:00:00.000Z");
const TITLE = "O último pagamento não foi confirmado.";
const OPEN = { name: "Abrir Assinatura" };
const connection = { online: true };

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => connection.online,
}));

const inGrace: PlanNoticeFacts = {
  accessEndsAt: "2026-06-14T15:00:00.000Z",
  nextChargeOn: null,
  organizationId: "org-a",
  readAt: NOW.getTime(),
  state: "grace",
  variants: null,
};

function Screen({
  facts = inGrace,
  onSubscription = false,
}: {
  facts?: PlanNoticeFacts | null;
  onSubscription?: boolean;
}): ReactElement {
  return (
    <div>
      <button type="button">Menu</button>
      <main id="conteudo" tabIndex={-1}>
        <GraceNoticeSlot facts={facts} onSubscription={onSubscription} />
      </main>
    </div>
  );
}

const content = () => screen.getByRole("main");
const menu = () => screen.getByRole("button", { name: "Menu" });
const settle = () => act(() => vi.runAllTimers());

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout"] });
  connection.online = true;
  (document.activeElement as HTMLElement | null)?.blur();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("onde o aviso de carência aparece", () => {
  it("sem conexão, fora da Assinatura, o aviso continua", () => {
    connection.online = false;
    render(<Screen />);
    expect(screen.queryByText(TITLE)).not.toBeNull();
  });

  it("sem conexão, na Assinatura, não mostra nada do plano", () => {
    connection.online = false;
    render(<Screen onSubscription />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("com conexão, na Assinatura, o aviso não aparece: quem diz é o cartão do plano", () => {
    render(<Screen onSubscription />);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(document.querySelector("[data-grace-notice]")).toBeNull();
  });
});

describe("o foco quando o aviso sai", () => {
  it("se algo tomou o foco no mesmo instante, ele fica onde está", () => {
    const view = render(<Screen />);
    screen.getByRole("link", OPEN).focus();
    view.rerender(<Screen facts={null} />);
    menu().focus();
    settle();
    expect(document.activeElement).toBe(menu());
  });

  it("o foco vai ao conteúdo sem rolar a página", () => {
    const view = render(<Screen />);
    const focus = vi.spyOn(content(), "focus");
    screen.getByRole("link", OPEN).focus();
    view.rerender(<Screen facts={null} />);
    settle();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});
